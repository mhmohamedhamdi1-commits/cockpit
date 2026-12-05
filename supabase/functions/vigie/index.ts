// Edge Function « vigie » : brique INDÉPENDANTE d'aide à la décision bourse.
// Seule à écrire dans les tables vigie_* (rôle de service). N'appelle AUCUN courtier : accepter une
// proposition signifie « je passe l'ordre moi-même chez mon courtier », l'exécution est ensuite saisie.
// Appels utilisateur : JWT aal2 obligatoire. Appel planifié : en-tête x-cron-secret.
// Cours : Alpha Vantage gratuit (clé VIGIE_AV_KEY côté serveur uniquement), cache dans vigie_bars.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { makeMarket, parisDay, expectedCloseDay } from '../_shared/vigie/market.js';
import { DEFAULT_WATCHLIST, DAILY_BUDGET, BUDGET_RESERVE, SYMBOL_RE, outOfScope, parseDaily, parseSearch } from '../_shared/vigie/av.js';
import { computePortfolio } from '../_shared/vigie/ledger.js';
import { DEFAULT_LIMITS } from '../_shared/vigie/config.js';
import { setFeeModel, getFeeModel, feeLabel } from '../_shared/vigie/fees.js';
import * as core from '../_shared/vigie/orders-core.js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('CK_SERVICE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const AV_KEY = Deno.env.get('VIGIE_AV_KEY') || '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') || '';
const APP_URL = (Deno.env.get('APP_URL') || '').replace(/\/$/, '');
const ORIGINS = (Deno.env.get('APP_ORIGINS') || APP_URL).split(',').filter(Boolean);
const cors = (req: Request) => {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : (ORIGINS[0] || '*'), 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
};
const E = core.VigieError;
const nowMs = () => Date.now();
const iso = (t: number) => new Date(t).toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function must<T>(r: { data: T; error: any }): T { if (r.error) throw new Error(r.error.message); return r.data; }
async function audit(uid: string, actor: string, action: string, orderId: string | null = null, details: unknown = null) {
  await admin.from('vigie_audit').insert({ user_id: uid, actor, action, order_id: orderId, details });
}

// ---------------- Alpha Vantage (budget partagé, arrêt dès la limite) ----------------
async function usedToday() { const d = parisDay(nowMs()); const r = must(await admin.from('vigie_usage').select('n').eq('day', d).maybeSingle()); return r?.n ?? 0; }
async function setUsage(n: number) { await admin.from('vigie_usage').upsert({ day: parisDay(nowMs()), n }); }
async function avCall(params: Record<string, string>) {
  if (!AV_KEY) throw new E('NO_KEY', 'Clé Alpha Vantage non configurée sur le serveur', 503);
  const n = await usedToday();
  if (n >= DAILY_BUDGET - BUDGET_RESERVE) throw new E('BUDGET', `Budget quotidien de requêtes atteint (${n}/${DAILY_BUDGET}) : nouvel essai demain`, 429);
  await setUsage(n + 1);
  const r = await fetch(`https://www.alphavantage.co/query?${new URLSearchParams({ ...params, apikey: AV_KEY })}`, { signal: AbortSignal.timeout(15000) });
  return r.json();
}
async function staleSymbols(symbols: string[]) {
  if (!symbols.length) return [];
  const target = expectedCloseDay(nowMs());
  const inst = must(await admin.from('vigie_instruments').select('symbol,last_fetch_at').in('symbol', symbols));
  const out: string[] = [];
  for (const i of inst as any[]) {
    if (i.last_fetch_at && nowMs() - Date.parse(i.last_fetch_at) < 6 * 3600e3) continue;   // jours fériés : pas d'appels répétés
    const last = must(await admin.from('vigie_bars').select('day').eq('symbol', i.symbol).order('day', { ascending: false }).limit(1));
    if (!last.length || last[0].day < target) out.push(i.symbol);
  }
  return out;
}
async function refreshSymbols(symbols: string[]) {
  const report = { demandes: symbols.length, misAJour: [] as string[], erreurs: [] as any[], arret: null as string | null };
  for (const [i, s] of symbols.entries()) {
    if (i > 0) await sleep(1300);
    try {
      const p = parseDaily(await avCall({ function: 'TIME_SERIES_DAILY', symbol: s, outputsize: 'compact' }));
      if (p.error) throw new E(p.error.code, p.error.message);
      must(await admin.from('vigie_bars').upsert(p.bars.map((b: any) => ({ symbol: s, ...b }))));
      await admin.from('vigie_instruments').update({ last_fetch_at: iso(nowMs()), last_error: null }).eq('symbol', s);
      report.misAJour.push(s);
    } catch (e: any) {
      await admin.from('vigie_instruments').update({ last_error: String(e.message).slice(0, 200) }).eq('symbol', s);
      report.erreurs.push({ symbol: s, message: e.message });
      if (e.code === 'RATE') await setUsage(DAILY_BUDGET);   // limite signalée : plus aucun appel aujourd'hui
      if (['BUDGET', 'RATE', 'NO_KEY'].includes(e.code)) { report.arret = e.message; break; }
    }
  }
  return { ...report, budget: { utilisees: await usedToday(), budget: DAILY_BUDGET } };
}

// ---------------- Chargement du contexte d'un utilisateur ----------------
async function ensureUser(uid: string) {
  const s = must(await admin.from('vigie_settings').select('*').eq('user_id', uid).maybeSingle());
  if (s) return s;
  must(await admin.from('vigie_instruments').upsert(DEFAULT_WATCHLIST.map((w) => ({ symbol: w.symbol, name: w.name, type: w.type, exchange: 'Euronext Paris' })), { onConflict: 'symbol', ignoreDuplicates: true }));
  must(await admin.from('vigie_watchlist').upsert(DEFAULT_WATCHLIST.map((w) => ({ user_id: uid, symbol: w.symbol, benchmark: !!w.benchmark })), { onConflict: 'user_id,symbol', ignoreDuplicates: true }));
  const row = { user_id: uid, limits: {}, fees: {}, paused: false };
  must(await admin.from('vigie_settings').upsert(row));
  await audit(uid, 'système', 'initialisation');
  return row;
}
async function allRows(q: () => any) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) { const r = must(await q().range(from, from + 999)) as any[]; out.push(...r); if (r.length < 1000) break; }
  return out;
}
async function loadCtx(uid: string) {
  const settings = await ensureUser(uid);
  const limits = { ...DEFAULT_LIMITS, ...(settings.limits || {}) };
  setFeeModel({ ...getFeeModel(), ...(settings.fees || {}) });
  const [wl, cash, fills, open] = await Promise.all([
    admin.from('vigie_watchlist').select('symbol,benchmark').eq('user_id', uid).then(must),
    admin.from('vigie_cash').select('*').eq('user_id', uid).then(must),
    allRows(() => admin.from('vigie_fills').select('*').eq('user_id', uid).order('created_at')),
    admin.from('vigie_orders').select('*').eq('user_id', uid).in('status', ['propose', 'approuve', 'partiel']).then(must),
  ]) as any[];
  const symbols = [...new Set([...wl.map((w: any) => w.symbol), ...fills.map((f: any) => f.symbol)])];
  const inst = symbols.length ? must(await admin.from('vigie_instruments').select('*').in('symbol', symbols)) as any[] : [];
  const bars: Record<string, any[]> = {};
  for (const r of (symbols.length ? await allRows(() => admin.from('vigie_bars').select('symbol,day,o,h,l,c,v').in('symbol', symbols).order('symbol').order('day')) : []))
    (bars[r.symbol] ||= []).push({ day: r.day, o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) });
  const bench = new Set(wl.filter((w: any) => w.benchmark).map((w: any) => w.symbol));
  const market = makeMarket({ instruments: inst.map((i: any) => ({ ...i, benchmark: bench.has(i.symbol) })), bars, now: nowMs });
  const movements = cash.map((m: any) => ({ type: m.type, amount: Number(m.amount), day: m.day, created_at: Date.parse(m.created_at) }));
  const fl = fills.map((f: any) => ({ symbol: f.symbol, side: f.side, qty: Number(f.qty), price: Number(f.price), fees: Number(f.fees), day: f.day, at: Date.parse(f.created_at) }));
  const prices = Object.fromEntries(symbols.map((s) => [s, market.quote(s).price]));
  const portfolio = computePortfolio({ movements, fills: fl, prices });
  const versions = open.length ? must(await admin.from('vigie_order_versions').select('*').in('order_id', open.map((o: any) => o.id))) as any[] : [];
  const openOrders = open.map((o: any) => ({ ...o, payload: versions.find((v) => v.order_id === o.id && v.version === o.version)?.payload }));
  const dayStart = iso(Date.parse(parisDay(nowMs()) + 'T00:00:00Z') - 3600e3);
  const acc = must(await admin.from('vigie_approvals').select('id', { count: 'exact', head: false }).eq('user_id', uid).eq('decision', 'approuve').gte('decided_at', dayStart)) as any[];
  return { uid, settings, limits, market, portfolio, openOrders, acceptedToday: acc.length, ctx: { market, now: nowMs(), limits, portfolio, ordersToday: acc.length } };
}

async function getOrder(uid: string, id: string) {
  const o = must(await admin.from('vigie_orders').select('*').eq('id', id).eq('user_id', uid).maybeSingle()) as any;
  if (!o) throw new E('NOT_FOUND', 'Ordre introuvable', 404);
  const v = must(await admin.from('vigie_order_versions').select('*').eq('order_id', id).eq('version', o.version).single()) as any;
  return { o, v };
}

async function insertProposal(L: any, draft: any, reasons: any, analysis: any, origin: string, actor: string) {
  const inst = L.market.instrument(draft.symbol);
  core.validateDraft(inst, draft);
  const quote = L.market.quote(draft.symbol);
  const payload = core.buildPayload(draft, inst, quote);
  const hash = await sha256(core.canonical(payload));
  const o = must(await admin.from('vigie_orders').insert({ user_id: L.uid, status: 'propose', version: 1, origin, symbol: draft.symbol, reasons, analysis, expires_at: iso(core.expiryFor(quote, nowMs(), L.limits)) }).select().single()) as any;
  must(await admin.from('vigie_order_versions').insert({ order_id: o.id, user_id: L.uid, version: 1, hash, payload }));
  await audit(L.uid, actor, 'proposition', o.id, { payload });
  return o.id;
}

async function expireStale(uid: string | null) {
  let q = admin.from('vigie_orders').select('id,user_id').eq('status', 'propose').lt('expires_at', iso(nowMs()));
  if (uid) q = q.eq('user_id', uid);
  const rows = must(await q) as any[];
  for (const r of rows) {
    await admin.from('vigie_orders').update({ status: 'expire', status_reason: 'Délai de décision dépassé', updated_at: iso(nowMs()) }).eq('id', r.id).eq('status', 'propose');
    await audit(r.user_id, 'système', 'statut:expire', r.id);
  }
  return rows.length;
}

async function analyse(uid: string, actor = 'système:surveillance') {
  await expireStale(uid);
  const L = await loadCtx(uid);
  const busy = new Set(L.openOrders.map((o: any) => o.symbol));
  let n = 0;
  for (const p of core.dailyProposals(L.ctx, { busySymbols: busy })) { try { await insertProposal(L, p.draft, p.reasons, p.analysis, 'proposition', actor); n++; } catch { /* cours indisponible */ } }
  await audit(uid, actor, 'analyse', null, { propositions: n });
  return n;
}

// ---------------- Actions ----------------
async function handle(uid: string, b: any) {
  const actor = 'utilisateur';
  switch (b.action) {
    case 'etat': {
      await ensureUser(uid);
      const wl = must(await admin.from('vigie_watchlist').select('symbol').eq('user_id', uid)) as any[];
      return { ok: true, usage: { utilisees: await usedToday(), budget: DAILY_BUDGET }, aMettreAJour: await staleSymbols(wl.map((w) => w.symbol)), frais: { ...getFeeModel(), label: feeLabel() }, cleConfiguree: !!AV_KEY };
    }
    case 'rafraichir': {
      await ensureUser(uid);
      const wl = must(await admin.from('vigie_watchlist').select('symbol').eq('user_id', uid)) as any[];
      const r = await refreshSymbols(await staleSymbols(wl.map((w) => w.symbol)));
      return { ...r, propositions: await analyse(uid, 'utilisateur:analyse') };
    }
    case 'analyser': return { propositions: await analyse(uid, 'utilisateur:analyse') };
    case 'recherche': {
      const q = String(b.q || '').trim().slice(0, 60);
      if (q.length < 2) throw new E('Q', 'Saisissez au moins 2 caractères', 400);
      const p = parseSearch(await avCall({ function: 'SYMBOL_SEARCH', keywords: q }));
      if (p.error) throw new E(p.error.code, p.error.message);
      return { resultats: p.results.slice(0, 10) };
    }
    case 'suivi_ajout': {
      await ensureUser(uid);
      const i = { symbol: String(b.symbol || '').toUpperCase(), name: String(b.name || '').slice(0, 80), type: b.type, currency: b.currency || 'EUR', exchange: b.exchange ? String(b.exchange).slice(0, 40) : null, isin: b.isin ? String(b.isin).slice(0, 12) : null };
      if (!SYMBOL_RE.test(i.symbol) || !i.name) throw new E('SYMBOL', 'Symbole ou nom invalide', 400);
      const why = outOfScope(i); if (why) throw new E('SCOPE', why, 400);
      must(await admin.from('vigie_instruments').upsert(i, { onConflict: 'symbol' }));
      must(await admin.from('vigie_watchlist').upsert({ user_id: uid, symbol: i.symbol }, { onConflict: 'user_id,symbol', ignoreDuplicates: true }));
      await audit(uid, actor, 'suivi_ajout', null, i);
      return { ajout: i.symbol, donnees: await refreshSymbols(await staleSymbols([i.symbol])) };
    }
    case 'suivi_retrait': {
      must(await admin.from('vigie_watchlist').delete().eq('user_id', uid).eq('symbol', String(b.symbol || '')).eq('benchmark', false));
      await audit(uid, actor, 'suivi_retrait', null, { symbol: b.symbol });
      return { ok: true };
    }
    case 'versement': {
      const amount = Math.round(Number(b.amount) * 100) / 100;
      if (!(amount > 0) || !['depot', 'retrait'].includes(b.type)) throw new E('CASH', 'Montant ou type invalide', 400);
      const today = parisDay(nowMs()); const day = /^\d{4}-\d{2}-\d{2}$/.test(b.day || '') && b.day <= today ? b.day : today;
      if (b.type === 'retrait') { const L = await loadCtx(uid); if (amount > L.portfolio.cash) throw new E('CASH', 'Retrait supérieur aux liquidités', 400); }
      must(await admin.from('vigie_cash').insert({ user_id: uid, type: b.type, amount, day, note: 'Déclaré par vous (mouvement fait chez votre courtier)' }));
      await audit(uid, actor, b.type === 'depot' ? 'versement' : 'retrait', null, { amount, day });
      return { ok: true };
    }
    case 'proposer': {
      const L = await loadCtx(uid);
      if (L.openOrders.some((o: any) => o.symbol === b.symbol)) throw new E('BUSY', 'Une proposition ou un ordre accepté existe déjà pour cette valeur');
      const p = core.requestedProposal(L.ctx, String(b.symbol || ''));
      return { id: await insertProposal(L, p.draft, p.reasons, p.analysis, 'demande', actor) };
    }
    case 'actualiser':
    case 'modifier': {
      const { o, v } = await getOrder(uid, b.id);
      if (!['propose', 'expire'].includes(o.status)) throw new E('STATE', `Modification impossible au statut « ${o.status} »`);
      const L = await loadCtx(uid);
      const cur = v.payload;
      const d = { symbol: cur.symbol, side: cur.side, qty: b.qty != null ? Number(b.qty) : cur.qty, type: b.type ?? cur.type, limitPrice: b.limitPrice != null ? Number(b.limitPrice) : cur.limitPrice, tif: cur.tif };
      const inst = L.market.instrument(d.symbol); core.validateDraft(inst, d);
      const quote = L.market.quote(d.symbol);
      const payload = core.buildPayload(d, inst, quote); const hash = await sha256(core.canonical(payload));
      must(await admin.from('vigie_order_versions').insert({ order_id: o.id, user_id: uid, version: o.version + 1, hash, payload }));
      must(await admin.from('vigie_orders').update({ version: o.version + 1, status: 'propose', status_reason: null, updated_at: iso(nowMs()), expires_at: iso(core.expiryFor(quote, nowMs(), L.limits)) }).eq('id', o.id).eq('version', o.version));
      await audit(uid, actor, 'nouvelle_version', o.id, { version: o.version + 1, payload });
      return { id: o.id, versionHash: hash };
    }
    case 'accepter': {
      const { o, v } = await getOrder(uid, b.id);
      if (o.status !== 'propose') throw new E('STATE', `Acceptation impossible au statut « ${o.status} »`);
      if (!b.versionHash || b.versionHash !== v.hash) throw new E('VERSION', 'La proposition a changé depuis son affichage : rechargez et vérifiez-la à nouveau');
      const L = await loadCtx(uid);
      const pf = core.withPending(L.portfolio, L.openOrders.filter((x: any) => x.status !== 'propose'), o.id, (s: string) => L.market.quote(s).price);
      try { core.preflightAccept({ order: o, payload: v.payload, market: L.market, portfolio: pf, limits: L.limits, now: nowMs(), paused: L.settings.paused, acceptedToday: L.acceptedToday }); }
      catch (e: any) { if (e.code === 'EXPIRED') { await admin.from('vigie_orders').update({ status: 'expire', status_reason: e.message, updated_at: iso(nowMs()) }).eq('id', o.id).eq('status', 'propose'); await audit(uid, 'système', 'statut:expire', o.id); } throw e; }
      // Mise à jour conditionnelle : un double clic ou deux appareils ne produisent qu'UNE acceptation.
      const upd = must(await admin.from('vigie_orders').update({ status: 'approuve', status_reason: 'Acceptée : à passer vous-même chez votre courtier, puis à saisir ici', updated_at: iso(nowMs()) }).eq('id', o.id).eq('status', 'propose').eq('version', o.version).select('id')) as any[];
      if (upd.length !== 1) throw new E('RACE', 'Proposition déjà traitée');
      must(await admin.from('vigie_approvals').insert({ order_id: o.id, user_id: uid, version_hash: v.hash, decision: 'approuve' }));
      await audit(uid, actor, 'acceptation', o.id, { version: o.version, hash: v.hash, payload: v.payload });
      return { id: o.id, status: 'approuve' };
    }
    case 'refuser': {
      const { o, v } = await getOrder(uid, b.id);
      if (o.status !== 'propose') throw new E('STATE', `Refus impossible au statut « ${o.status} »`);
      const upd = must(await admin.from('vigie_orders').update({ status: 'refuse', updated_at: iso(nowMs()) }).eq('id', o.id).eq('status', 'propose').select('id')) as any[];
      if (upd.length !== 1) throw new E('RACE', 'Proposition déjà traitée');
      must(await admin.from('vigie_approvals').insert({ order_id: o.id, user_id: uid, version_hash: v.hash, decision: 'refuse' }));
      await audit(uid, actor, 'statut:refuse', o.id);
      return { id: o.id, status: 'refuse' };
    }
    case 'execution': return recordExecution(uid, b);
    case 'non_execute': {
      const { o } = await getOrder(uid, b.id);
      if (!['approuve', 'partiel'].includes(o.status)) throw new E('STATE', `Impossible au statut « ${o.status} »`);
      must(await admin.from('vigie_orders').update({ status: 'annule', status_reason: Number(o.filled_qty) ? 'Reste non exécuté (déclaré par vous)' : 'Non exécutée (déclaré par vous)', updated_at: iso(nowMs()) }).eq('id', o.id));
      await audit(uid, actor, 'statut:annule', o.id);
      return { id: o.id, status: 'annule' };
    }
    case 'saisie': {
      const L = await loadCtx(uid);
      const sym = String(b.symbol || '');
      const inst = L.market.instrument(sym);
      const held = L.portfolio.positions.find((p: any) => p.symbol === sym)?.qty ?? 0;
      const t = core.validateTrade({ inst, d: { ...b, symbol: sym }, held, close: inst ? L.market.history(sym, { to: b.day || parisDay(nowMs()) }).at(-1) : null, confirm: !!b.confirm, today: parisDay(nowMs()) });
      const payload = { symbol: sym, isin: inst.isin ?? null, name: inst.name, side: b.side, qty: t.qty, type: 'limite', limitPrice: t.price, tif: 'jour', refPrice: t.price, refQuoteTs: nowMs(), refQuoteLabel: 'Saisie manuelle' };
      const hash = await sha256(core.canonical(payload));
      const o = must(await admin.from('vigie_orders').insert({ user_id: uid, status: 'approuve', version: 1, origin: 'saisie', symbol: sym, reasons: { synthese: 'Opération saisie directement (sans proposition)' }, expires_at: iso(nowMs()) }).select().single()) as any;
      must(await admin.from('vigie_order_versions').insert({ order_id: o.id, user_id: uid, version: 1, hash, payload }));
      must(await admin.from('vigie_approvals').insert({ order_id: o.id, user_id: uid, version_hash: hash, decision: 'approuve' }));
      await audit(uid, actor, 'saisie_directe', o.id, { payload, day: t.day, fees: t.fees });
      return recordExecution(uid, { id: o.id, qty: t.qty, price: t.price, fees: t.fees, day: t.day });
    }
    case 'reglages': {
      const s = await ensureUser(uid); const patch: any = { updated_at: iso(nowMs()) };
      if (b.limits) { const next = { ...(s.limits || {}) }; for (const k of Object.keys(DEFAULT_LIMITS)) if (b.limits[k] != null && b.limits[k] !== '') { const x = Number(b.limits[k]); if (!(x >= 0) || !Number.isFinite(x)) throw new E('LIMITS', `Valeur invalide pour ${k}`, 400); next[k] = x; } patch.limits = next; }
      if (b.fees) { const f: any = {}; for (const k of ['fixed', 'pct', 'min']) { const x = Number(b.fees[k]); if (!(x >= 0) || !Number.isFinite(x)) throw new E('FEES', 'Frais invalides', 400); f[k] = x; } patch.fees = f; }
      if (typeof b.paused === 'boolean') patch.paused = b.paused;
      must(await admin.from('vigie_settings').update(patch).eq('user_id', uid));
      await audit(uid, actor, 'reglages', null, patch);
      return { ok: true };
    }
    case 'releve': {
      const L = await loadCtx(uid);
      const ecarts = core.reconcileDiffs(L.portfolio, { cash: b.cash, positions: b.positions || {} });
      await audit(uid, actor, 'rapprochement_releve', null, { ecarts });
      return { ecarts, at: iso(nowMs()) };
    }
    default: throw new E('ACTION', 'Action inconnue', 400);
  }
}

async function recordExecution(uid: string, b: any) {
  const { o, v } = await getOrder(uid, b.id);
  const L = await loadCtx(uid);
  const held = L.portfolio.positions.find((p: any) => p.symbol === v.payload.symbol)?.qty ?? 0;
  const x = core.validateExecution({ order: o, payload: v.payload, held, qty: b.qty, price: b.price, fees: b.fees, day: b.day, today: parisDay(nowMs()), createdDay: parisDay(Date.parse(o.created_at)) });
  must(await admin.from('vigie_fills').insert({ user_id: uid, order_id: o.id, symbol: v.payload.symbol, side: v.payload.side, qty: x.qty, price: x.price, fees: x.fees, day: x.day }));
  const fills = must(await admin.from('vigie_fills').select('qty,price,fees').eq('order_id', o.id)) as any[];
  const agg = core.aggregateFills(fills);
  const status = agg.filled_qty >= v.payload.qty ? 'execute' : 'partiel';
  must(await admin.from('vigie_orders').update({ ...agg, status, status_reason: 'Exécution saisie par vous', updated_at: iso(nowMs()) }).eq('id', o.id));
  await audit(uid, 'utilisateur', `statut:${status}`, o.id, { qty: x.qty, price: x.price, fees: x.fees, day: x.day });
  return { id: o.id, status, warnings: x.warnings };
}

async function cron() {
  const wl = must(await admin.from('vigie_watchlist').select('user_id,symbol')) as any[];
  const data = await refreshSymbols(await staleSymbols([...new Set(wl.map((w) => w.symbol))]));
  await expireStale(null);
  let propositions = 0;
  for (const uid of new Set(wl.map((w) => w.user_id))) { try { propositions += await analyse(uid as string); } catch (e) { console.error('analyse', e); } }
  return { data, propositions };
}

Deno.serve(async (req) => {
  const h = cors(req);
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...h, 'Content-Type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === 'cron') {
      if (!CRON_SECRET || req.headers.get('x-cron-secret') !== CRON_SECRET) return json({ error: 'Interdit' }, 403);
      return json(await cron());
    }
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!jwt) return json({ error: 'Authentification requise' }, 401);
    const { data: u, error } = await admin.auth.getUser(jwt);
    if (error || !u?.user) return json({ error: 'Session invalide' }, 401);
    let aal = '';
    try { aal = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal; } catch { /* */ }
    if (aal !== 'aal2') return json({ error: 'MFA requise' }, 403);
    return json(await handle(u.user.id, body));
  } catch (e: any) {
    if (e instanceof core.VigieError) return json({ error: e.message, code: e.code }, e.http || 409);
    console.error(e);
    return json({ error: 'Erreur interne' }, 500);
  }
});
