// Edge Function « vigie » : brique INDÉPENDANTE d'aide à la décision bourse, marché en direct.
// • Balayage automatique (tâche planifiée toutes les 5 min) de TOUT le marché liquide US + Europe, sans liste à constituer.
// • Analyse approfondie des meilleurs candidats (méthodes documentées), opportunités d'ACHAT et de VENTE argumentées.
// • L'utilisateur VALIDE (avec la quantité réellement achetée/vendue) ou REJETTE. Aucun courtier, aucun ordre transmis.
// Source : Yahoo Finance (sans clé ; actions US : « Nasdaq Real Time Price »). Seule cette fonction écrit dans vigie_*.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { yahooClient, DEFAULT_SCAN, INDEXES, FX_PAIRS, REGION_CCY, fxTable, freshnessLabel, localThresholds } from '../_shared/vigie/yahoo.js';
import { analyzeBuy, analyzeExit, marketRegime, snapshotScore, sizeEUR, sizeText } from '../_shared/vigie/skills/opportunities.js';
import { computePortfolio } from '../_shared/vigie/ledger.js';
import { DEFAULT_LIMITS } from '../_shared/vigie/config.js';
import { setFeeModel, getFeeModel, feeLabel, simFee } from '../_shared/vigie/fees.js';
import * as core from '../_shared/vigie/orders-core.js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('CK_SERVICE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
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
const parisDay = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
const DEF_PREFS = { minScore: 0, capitalRef: 10000, regions: DEFAULT_SCAN.regions, nbUS: 15, nbMonde: 5 };
const EUROPE = new Set(['fr', 'de', 'nl', 'gb', 'ch', 'it', 'es', 'be', 'se', 'dk', 'fi']);
const zoneOf = (region: string | null) => (region === 'us' ? 'us' : 'monde');
async function sha256(s: string) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function must<T>(r: { data: T; error: any }): T { if (r.error) throw new Error(r.error.message); return r.data; }
async function audit(uid: string, actor: string, action: string, orderId: string | null = null, details: unknown = null) { await admin.from('vigie_audit').insert({ user_id: uid, actor, action, order_id: orderId, details }); }
async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) { for (let i = 0; i < items.length; i += n) await Promise.all(items.slice(i, i + n).map(fn)); }

// ---------------- Source de cotations (jeton de session conservé entre les appels) ----------------
async function yahoo() {
  const kv = must(await admin.from('vigie_kv').select('value').eq('key', 'yahoo').maybeSingle()) as any;
  const yc = yahooClient({ session: kv?.value ?? null });
  const before = kv?.value?.crumb;
  return { yc, save: async () => { const s = yc.session; if (s?.crumb && s.crumb !== before) await admin.from('vigie_kv').upsert({ key: 'yahoo', value: s, updated_at: iso(nowMs()) }); } };
}
const pack = (bars: any[]) => ({ d: bars.map((b) => b.day), o: bars.map((b) => b.o), h: bars.map((b) => b.h), l: bars.map((b) => b.l), c: bars.map((b) => b.c), v: bars.map((b) => b.v) });
const unpack = (p: any) => (p?.d || []).map((d: string, i: number) => ({ day: d, o: p.o[i], h: p.h[i], l: p.l[i], c: p.c[i], v: p.v[i] }));

/** Historiques 2 ans : relus depuis le cache, téléchargés une fois par jour au plus. */
async function ensureSeries(yc: any, symbols: string[]) {
  const out: Record<string, any[]> = {};
  if (!symbols.length) return out;
  const today = parisDay(nowMs());
  const rows = must(await admin.from('vigie_series').select('symbol,bars,fetched_on').in('symbol', symbols)) as any[];
  const fresh = new Set(rows.filter((r) => r.fetched_on === today).map((r) => r.symbol));
  for (const r of rows) out[r.symbol] = unpack(r.bars);
  const todo = symbols.filter((s) => !fresh.has(s));
  const up: any[] = [];
  await pool(todo, 8, async (s) => { const r = await yc.chart(s, '2y'); if (r.bars.length > 30) { out[s] = r.bars; up.push({ symbol: s, bars: pack(r.bars), fetched_on: today, updated_at: iso(nowMs()) }); } });
  for (let i = 0; i < up.length; i += 25) await admin.from('vigie_series').upsert(up.slice(i, i + 25));
  return out;
}
async function saveInstruments(quotes: any[]) {
  const rows = quotes.filter((q) => q?.symbol && /^[A-Z0-9.\-^=]{1,20}$/.test(q.symbol)).map((q) => ({
    symbol: q.symbol, name: String(q.name || q.symbol).slice(0, 120), type: q.symbol.startsWith('^') ? 'indice' : q.symbol.endsWith('=X') ? 'devise' : q.type === 'etf' ? 'etf' : 'action',
    currency: q.currency || 'USD', exchange: q.exchange || null, region: q.region || null, quote: q, quote_at: iso(nowMs()) }));
  for (let i = 0; i < rows.length; i += 200) await admin.from('vigie_instruments').upsert(rows.slice(i, i + 200));
}

// ---------------- Contexte utilisateur ----------------
async function ensureUser(uid: string) {
  const s = must(await admin.from('vigie_settings').select('*').eq('user_id', uid).maybeSingle()) as any;
  if (s) return s;
  const row = { user_id: uid, limits: {}, fees: {}, paused: false };
  must(await admin.from('vigie_settings').upsert(row));
  await audit(uid, 'système', 'initialisation');
  return row;
}
const prefsOf = (s: any) => {
  const saved = (s?.limits || {}).prefs; const p = { ...DEF_PREFS, ...(saved || {}) };
  if (saved && saved.nbUS == null) { p.minScore = 0; p.regions = DEF_PREFS.regions; }   // anciens réglages : passage aux quotas 15 US + 5 monde
  return p;
};
async function loadUser(uid: string, quotes: Record<string, any>, fx: Record<string, number>) {
  const settings = await ensureUser(uid);
  const limits = { ...DEFAULT_LIMITS, ...(settings.limits || {}) }; delete (limits as any).prefs;
  setFeeModel({ ...getFeeModel(), ...(settings.fees || {}) });
  const [cash, fills, open] = await Promise.all([
    admin.from('vigie_cash').select('*').eq('user_id', uid).then(must),
    admin.from('vigie_fills').select('*').eq('user_id', uid).order('created_at').then(must),
    admin.from('vigie_orders').select('*').eq('user_id', uid).eq('status', 'propose').then(must),
  ]) as any[];
  const movements = cash.map((m: any) => ({ type: m.type, amount: Number(m.amount), day: m.day, created_at: Date.parse(m.created_at) }));
  const fe = core.fillsEUR(fills.map((f: any) => ({ ...f, at: Date.parse(f.created_at) })));
  const pos = core.positionsCcy(fe);
  const prices: Record<string, number | null> = {};
  for (const s of Object.keys(pos)) { const q = quotes[s]; prices[s] = q?.price ? q.price * (fx[q.currency] ?? 1) : null; }
  const portfolio = computePortfolio({ movements, fills: fe, prices });
  const prefs = prefsOf(settings);
  const capital = portfolio.value && portfolio.value > 0 ? portfolio.value : prefs.capitalRef;
  return { uid, settings, limits, prefs, portfolio, pos, open, capital, cash: movements.length ? portfolio.cash : null };
}

async function insertProposal(uid: string, opp: any, q: any, fx: number, qty: number, extra: any = {}) {
  const payload = { symbol: q.symbol, isin: null, name: q.name, exchange: q.exchange, currency: q.currency, side: opp.side, qty, type: 'limite',
    limitPrice: opp.side === 'achat' ? opp.niveaux.limite : Math.round(q.price * 0.997 * 1e4) / 1e4, tif: 'jour', refPrice: q.price, refQuoteTs: q.time ?? nowMs(), refQuoteLabel: freshnessLabel(q), fx };
  const hash = await sha256(core.canonical(payload));
  const reasons = { synthese: opp.synthese + (extra.sizeText ? ' ' + extra.sizeText : ''), pour: opp.pour, contre: opp.contre, risques: opp.risques, changerait: opp.changerait };
  const analysis = { score: opp.score, confiance: opp.confiance ?? null, confianceLabel: opp.confianceLabel ?? null, facteurs: opp.facteurs ?? [], resume: opp.resume ?? null, region: q.region ?? null, kind: opp.kind ?? opp.side, signaux: opp.signaux ?? [], niveaux: opp.niveaux, taille: extra.size ?? null, faits: opp.faits ?? null, horizon: opp.horizonSeances ?? null, actualites: extra.news ?? [], fx };
  const o = must(await admin.from('vigie_orders').insert({ user_id: uid, status: 'propose', version: 1, origin: 'proposition', symbol: q.symbol, reasons, analysis, expires_at: iso(nowMs() + 3 * 86400e3) }).select('id').single()) as any;
  must(await admin.from('vigie_order_versions').insert({ order_id: o.id, user_id: uid, version: 1, hash, payload }));
  await audit(uid, 'système:analyse', opp.side === 'achat' ? 'opportunite_achat' : 'opportunite_vente', o.id, { score: opp.score, qty, prix: q.price, devise: q.currency });
  return o.id;
}
async function expire(id: string, uid: string, reason: string) {
  const r = must(await admin.from('vigie_orders').update({ status: 'expire', status_reason: reason, updated_at: iso(nowMs()) }).eq('id', id).eq('status', 'propose').select('id')) as any[];
  if (r.length) await audit(uid, 'système:analyse', 'statut:expire', id, { raison: reason });
}

// ---------------- Balayage du marché ----------------
async function scan({ forced = false } = {}) {
  const t0 = nowMs(); const errors: any[] = [];
  const { yc, save } = await yahoo();
  const idx = await yc.quotes([...Object.values(INDEXES), ...Object.values(FX_PAIRS)]);
  const fx = fxTable(idx);
  const iq = (s: string) => idx.find((q: any) => q.symbol === s);
  const usOpen = iq(INDEXES.spx)?.marketState === 'REGULAR', euOpen = iq(INDEXES.eu)?.marketState === 'REGULAR';
  const users = must(await admin.from('vigie_settings').select('user_id,limits')) as any[];
  if (!forced && !usOpen && !euOpen) { await save(); return { skipped: 'Marchés fermés', at: iso(nowMs()) }; }
  const idxSeries = await ensureSeries(yc, [INDEXES.spx, INDEXES.eu]);
  const regime = {
    us: marketRegime({ idxBars: idxSeries[INDEXES.spx], idxQuote: iq(INDEXES.spx), vix: iq(INDEXES.vix), name: 'S&P 500' }),
    eu: marketRegime({ idxBars: idxSeries[INDEXES.eu], idxQuote: iq(INDEXES.eu), vix: iq(INDEXES.vix), name: 'Euro Stoxx 50' }),
  };
  // Univers : régions demandées par au moins un utilisateur, marchés ouverts (ou tous si balayage forcé)
  const wanted = new Set<string>(users.flatMap((u) => prefsOf(u).regions)); if (!wanted.size) DEFAULT_SCAN.regions.forEach((r) => wanted.add(r));
  const uni: any[] = []; const scannedRegions = new Set<string>();
  if (wanted.has('us') && (forced || usOpen)) {
    let off = 0, total = 1;
    while (off < total && off < 3000) {
      try { const r = await yc.screener({ ...DEFAULT_SCAN, regions: ['us'] }, { offset: off, size: 250 }); total = r.total; uni.push(...r.quotes); if (!r.quotes.length) break; }
      catch (e: any) { errors.push({ etape: 'screener', regions: ['us'], message: e.message }); break; }
      off += 250;
    }
    scannedRegions.add('us');
  }
  // Reste du monde : les 250 plus grandes capitalisations de chaque place (seuils convertis en devise locale)
  const world = [...wanted].filter((r) => r !== 'us' && (REGION_CCY as any)[r]);
  if (world.length && (forced || usOpen || euOpen)) {
    for (const r of world) {
      try { const res = await yc.screener(localThresholds(r, fx), { size: 250, sortField: 'intradaymarketcap', sortType: 'DESC' }); uni.push(...res.quotes.filter((q: any) => q.price)); scannedRegions.add(r); }
      catch (e: any) { errors.push({ etape: 'screener', regions: [r], message: e.message }); }
    }
  }
  // Présélection (photographie) puis analyse approfondie des meilleurs candidats + positions détenues
  const chg = uni.map((q) => q.chg52Pct ?? -1e9).sort((a, b) => a - b);
  const rank = (v: number | null) => { const x = v ?? -1e9; let lo = 0, hi = chg.length; while (lo < hi) { const m = (lo + hi) >> 1; if (chg[m] < x) lo = m + 1; else hi = m; } return chg.length ? lo / chg.length : 0; };
  const scored = uni.map((q) => ({ q, ...snapshotScore(q, { now: nowMs(), chg52Rank: rank(q.chg52Pct) }) })).filter((x) => x.score >= 20).sort((a, b) => b.score - a.score);
  const cands = [...scored.filter((x) => x.q.region === 'us').slice(0, 50), ...scored.filter((x) => x.q.region !== 'us').slice(0, 30)];
  const heldRows = must(await admin.from('vigie_fills').select('user_id,symbol')) as any[];
  const heldSyms = [...new Set(heldRows.map((r) => r.symbol))];
  const quotes: Record<string, any> = Object.fromEntries(uni.map((q) => [q.symbol, q]));
  const missing = heldSyms.filter((s) => !quotes[s]);
  if (missing.length) for (const q of await yc.quotes(missing)) quotes[q.symbol] = q;
  await saveInstruments([...cands.map((x) => x.q), ...heldSyms.map((s) => quotes[s]).filter(Boolean), ...idx]);
  const series = await ensureSeries(yc, [...new Set([...cands.map((x) => x.q.symbol), ...heldSyms])]);
  const today = parisDay(nowMs());
  // Deux passes (limite de calcul des fonctions) : score rapide pour tous, puis statistique historique pour les meilleurs
  const regOf = (q: any) => (EUROPE.has(q.region) ? regime.eu : regime.us);
  const pre: any[] = [];
  for (const x of cands) {
    try { const o = analyzeBuy({ q: x.q, bars: series[x.q.symbol] || [], regime: regOf(x.q), now: nowMs(), today, limits: DEFAULT_LIMITS, capital: null, minScore: 0, edges: false }); if (o) pre.push({ x, score: o.score }); }
    catch (e: any) { errors.push({ etape: 'analyse', symbol: x.q.symbol, message: e.message }); }
  }
  const maxUS = Math.max(...users.map((u) => prefsOf(u).nbUS), 15) + 8, maxW = Math.max(...users.map((u) => prefsOf(u).nbMonde), 5) + 5;
  const keep = [...pre.filter((p) => p.x.q.region === 'us').sort((a, b) => b.score - a.score).slice(0, maxUS), ...pre.filter((p) => p.x.q.region !== 'us').sort((a, b) => b.score - a.score).slice(0, maxW)];
  const opps: any[] = [];
  for (const { x } of keep) {
    try { const o = analyzeBuy({ q: x.q, bars: series[x.q.symbol] || [], regime: regOf(x.q), now: nowMs(), today, limits: DEFAULT_LIMITS, capital: null, minScore: 0 }); if (o) opps.push({ ...o, q: x.q }); }
    catch (e: any) { errors.push({ etape: 'analyse', symbol: x.q.symbol, message: e.message }); }
  }
  // Opportunités du marché (publiques) : actives / disparues
  const activeSyms = new Set(opps.map((o) => o.symbol));
  for (let i = 0; i < opps.length; i += 50) await admin.from('vigie_opportunities').upsert(opps.slice(i, i + 50).map((o) => { const { q, ...a } = o; return { symbol: o.symbol, status: 'active', side: 'achat', score: o.score, region: q.region, analysis: a, quote: q, updated_at: iso(nowMs()) }; }));
  const prevActive = must(await admin.from('vigie_opportunities').select('symbol,region').eq('status', 'active')) as any[];
  const gone = prevActive.filter((p) => !activeSyms.has(p.symbol) && scannedRegions.has(p.region)).map((p) => p.symbol);
  if (gone.length) await admin.from('vigie_opportunities').update({ status: 'disparue', updated_at: iso(nowMs()) }).in('symbol', gone);
  // Par utilisateur : propositions d'achat (taille selon son capital) et de vente (positions détenues)
  let proposals = 0, exits = 0;
  const newsCache: Record<string, any[]> = {};
  for (const u of users) {
    try {
      const U = await loadUser(u.user_id, quotes, fx);
      const openBy = new Map(U.open.map((o: any) => [o.symbol, o]));
      const recentRefusals = must(await admin.from('vigie_orders').select('symbol').eq('user_id', U.uid).eq('status', 'refuse').gte('updated_at', iso(nowMs() - 3 * 86400e3))) as any[];
      const cooldown = new Set(recentRefusals.map((r) => r.symbol));
      // expirer les achats dont l'opportunité a disparu (région balayée)
      for (const o of U.open as any[]) {
        const q = quotes[o.symbol];
        if ((o.analysis?.kind ?? 'achat') === 'achat' && !activeSyms.has(o.symbol) && q && scannedRegions.has(q.region)) await expire(o.id, U.uid, 'Opportunité disparue : les conditions d\'achat ne sont plus réunies');
      }
      if (!U.settings.paused) {
        // Quotas : nbUS propositions d'achat sur les actions américaines, nbMonde sur le reste du monde (complétées à chaque balayage)
        const openActive = (U.open as any[]).filter((o) => (o.analysis?.kind ?? 'achat') === 'achat' && activeSyms.has(o.symbol));
        for (const zone of ['us', 'monde']) {
          let room = Math.max(0, (zone === 'us' ? U.prefs.nbUS : U.prefs.nbMonde) - openActive.filter((o) => zoneOf(quotes[o.symbol]?.region ?? o.analysis?.region) === zone).length);
          for (const o of opps.filter((x) => zoneOf(x.q.region) === zone && x.score >= U.prefs.minScore).sort((a, b) => b.score - a.score)) {
            if (room <= 0) break;
            if (openBy.has(o.symbol) || U.pos[o.symbol]?.qty > 0 || cooldown.has(o.symbol)) continue;
            const q = o.q; const rate = fx[q.currency] ?? null; if (!rate) continue;
            const reg = EUROPE.has(q.region) ? regime.eu : regime.us;
            const size = sizeEUR({ capital: U.capital, cash: U.cash, entry: o.niveaux.limite, stop: o.niveaux.stop, fx: rate, limits: U.limits, exposure: reg.exposure });
            if (size.qty < 1) continue;
            newsCache[q.symbol] ??= await yc.news(q.symbol, 3);
            await insertProposal(U.uid, o, q, rate, size.qty, { size, sizeText: sizeText(size), news: newsCache[q.symbol] });
            proposals++; room--;
          }
        }
      }
      // ventes : chaque position détenue est réévaluée à chaque balayage
      for (const [sym, p] of Object.entries(U.pos) as any[]) {
        if (!(p.qty > 0)) continue;
        const q = quotes[sym]; if (!q?.price) continue;
        const valueEUR = p.qty * q.price * (fx[q.currency] ?? 1);
        const ex = analyzeExit({ q, bars: series[sym] || [], regime: q.region === 'us' ? regime.us : regime.eu, now: nowMs(), today, position: { qty: p.qty, avgCostCcy: p.avgCostCcy, valueEUR }, limits: U.limits, capital: U.capital });
        const cur = openBy.get(sym) as any;
        if (ex && !cur) { await insertProposal(U.uid, ex, q, fx[q.currency] ?? 1, ex.qty); exits++; }
        else if (!ex && cur && cur.analysis?.kind && cur.analysis.kind !== 'achat') await expire(cur.id, U.uid, 'Condition de vente disparue');
      }
    } catch (e: any) { errors.push({ etape: 'utilisateur', message: e.message }); }
  }
  await save();
  const summary = { forced, regime: { us: { ...regime.us }, eu: { ...regime.eu }, ouverts: { us: usOpen, eu: euOpen }, fx }, universe: uni.length, candidates: cands.length, opportunities: opps.length, proposals, exits, duration_ms: nowMs() - t0, errors: errors.slice(0, 20) };
  await admin.from('vigie_scans').insert(summary);
  await admin.from('vigie_scans').delete().lt('at', iso(nowMs() - 14 * 86400e3));
  return summary;
}

// ---------------- Actions utilisateur ----------------
async function fxFor(yc: any, cur: string) { if (cur === 'EUR') return 1; const pair = (FX_PAIRS as any)[cur]; if (!pair) throw new E('FX', `Devise ${cur} non gérée`, 400); const [q] = await yc.quotes([pair]); if (!q?.price) throw new E('FX', 'Taux de change indisponible', 503); return 1 / q.price; }
async function heldQty(uid: string, symbol: string) { const f = must(await admin.from('vigie_fills').select('side,qty').eq('user_id', uid).eq('symbol', symbol)) as any[]; return f.reduce((s, x) => s + (x.side === 'achat' ? 1 : -1) * Number(x.qty), 0); }

async function handle(uid: string, b: any) {
  switch (b.action) {
    case 'etat': {
      await ensureUser(uid);
      const last = must(await admin.from('vigie_scans').select('*').order('at', { ascending: false }).limit(1)) as any[];
      return { ok: true, dernierBalayage: last[0] ?? null, frais: { ...getFeeModel(), label: feeLabel() } };
    }
    case 'cours': {
      const syms = [...new Set((b.symbols || []).map((s: string) => String(s).toUpperCase()).filter((s: string) => /^[A-Z0-9.\-^=]{1,20}$/.test(s)))].slice(0, 120) as string[];
      if (!syms.length) return { cours: [] };
      const { yc, save } = await yahoo();
      const qs = await yc.quotes([...syms, ...Object.values(FX_PAIRS)]); await save();
      const fx = fxTable(qs);
      return { cours: qs.filter((q: any) => syms.includes(q.symbol)).map((q: any) => ({ ...q, label: freshnessLabel(q), fxEUR: fx[q.currency] ?? null })), fx, at: iso(nowMs()) };
    }
    case 'analyser': {
      await ensureUser(uid);
      const last = must(await admin.from('vigie_scans').select('at').order('at', { ascending: false }).limit(1)) as any[];
      if (last[0] && nowMs() - Date.parse(last[0].at) < 120e3) return { deja: true, at: last[0].at };
      return scan({ forced: true });
    }
    case 'valider': {
      const o = must(await admin.from('vigie_orders').select('*').eq('id', b.id).eq('user_id', uid).maybeSingle()) as any;
      if (!o) throw new E('NOT_FOUND', 'Proposition introuvable', 404);
      const v = must(await admin.from('vigie_order_versions').select('*').eq('order_id', o.id).eq('version', o.version).single()) as any;
      const p = v.payload;
      const x = core.validateValidation({ order: o, payload: p, held: await heldQty(uid, p.symbol), qty: b.qty, price: b.price, fees: b.fees, day: b.day, today: parisDay(nowMs()) });
      const { yc, save } = await yahoo(); const rate = await fxFor(yc, p.currency || 'EUR'); await save();
      const upd = must(await admin.from('vigie_orders').update({ status: 'execute', filled_qty: x.qty, avg_fill_price: x.price, fees: x.fees, status_reason: p.side === 'achat' ? 'Achat validé par vous' : 'Vente validée par vous', updated_at: iso(nowMs()) }).eq('id', o.id).eq('status', 'propose').select('id')) as any[];
      if (upd.length !== 1) throw new E('RACE', 'Proposition déjà traitée');
      must(await admin.from('vigie_approvals').insert({ order_id: o.id, user_id: uid, version_hash: v.hash, decision: 'approuve' }));
      must(await admin.from('vigie_fills').insert({ user_id: uid, order_id: o.id, symbol: p.symbol, side: p.side, qty: x.qty, price: x.price, fees: x.fees, day: x.day, currency: p.currency || 'EUR', fx: rate }));
      await audit(uid, 'utilisateur', 'validation', o.id, { qty: x.qty, prix: x.price, devise: p.currency, fx: rate, frais: x.fees });
      return { id: o.id, status: 'execute', warnings: x.warnings };
    }
    case 'rejeter': {
      const v = must(await admin.from('vigie_order_versions').select('hash').eq('order_id', b.id).eq('user_id', uid).limit(1)) as any[];
      const upd = must(await admin.from('vigie_orders').update({ status: 'refuse', status_reason: 'Rejetée par vous', updated_at: iso(nowMs()) }).eq('id', b.id).eq('user_id', uid).eq('status', 'propose').select('id')) as any[];
      if (upd.length !== 1) throw new E('RACE', 'Proposition déjà traitée');
      must(await admin.from('vigie_approvals').insert({ order_id: b.id, user_id: uid, version_hash: v[0]?.hash ?? '', decision: 'refuse' }));
      await audit(uid, 'utilisateur', 'statut:refuse', b.id);
      return { id: b.id, status: 'refuse' };
    }
    case 'saisie': {
      // opération faite hors proposition (ex. positions déjà détenues) : le titre est vérifié auprès de la source
      await ensureUser(uid);
      const sym = String(b.symbol || '').trim().toUpperCase();
      if (!/^[A-Z0-9.\-]{1,20}$/.test(sym)) throw new E('SYMBOL', 'Symbole invalide (ex. AAPL, MC.PA, NVDA)', 400);
      const { yc, save } = await yahoo();
      const [q] = await yc.quotes([sym]);
      if (!q?.price) { await save(); throw new E('SYMBOL', `Symbole « ${sym} » introuvable`, 400); }
      const held = await heldQty(uid, sym);
      const t = core.validateTrade({ inst: { symbol: sym, type: 'action', name: q.name }, d: { ...b, symbol: sym }, held, close: { c: q.price, day: 'dernier cours' }, confirm: !!b.confirm || (b.day && b.day < parisDay(nowMs())), today: parisDay(nowMs()) });
      let rate = 1;
      if (q.currency !== 'EUR') {
        const pair = (FX_PAIRS as any)[q.currency]; if (!pair) { await save(); throw new E('FX', `Devise ${q.currency} non gérée`, 400); }
        const h = await yc.chart(pair, '2y'); const bar = [...h.bars].reverse().find((x: any) => x.day <= t.day) ?? h.bars.at(-1);
        rate = bar ? 1 / bar.c : await fxFor(yc, q.currency);
      }
      await save();
      await saveInstruments([q]);
      const payload = { symbol: sym, isin: null, name: q.name, exchange: q.exchange, currency: q.currency, side: b.side, qty: t.qty, type: 'limite', limitPrice: t.price, tif: 'jour', refPrice: t.price, refQuoteTs: nowMs(), refQuoteLabel: 'Saisie manuelle', fx: rate };
      const hash = await sha256(core.canonical(payload));
      const o = must(await admin.from('vigie_orders').insert({ user_id: uid, status: 'execute', version: 1, origin: 'saisie', symbol: sym, filled_qty: t.qty, avg_fill_price: t.price, fees: t.fees, status_reason: 'Saisie directe', reasons: { synthese: 'Opération saisie directement (sans proposition)' }, analysis: { kind: b.side }, expires_at: iso(nowMs()) }).select('id').single()) as any;
      must(await admin.from('vigie_order_versions').insert({ order_id: o.id, user_id: uid, version: 1, hash, payload }));
      must(await admin.from('vigie_fills').insert({ user_id: uid, order_id: o.id, symbol: sym, side: b.side, qty: t.qty, price: t.price, fees: t.fees, day: t.day, currency: q.currency, fx: rate }));
      await audit(uid, 'utilisateur', 'saisie_directe', o.id, { payload, day: t.day });
      return { id: o.id, status: 'execute', name: q.name, currency: q.currency, fx: rate };
    }
    case 'versement': {
      const amount = Math.round(Number(b.amount) * 100) / 100;
      if (!(amount > 0) || !['depot', 'retrait'].includes(b.type)) throw new E('CASH', 'Montant ou type invalide', 400);
      const today = parisDay(nowMs()); const day = /^\d{4}-\d{2}-\d{2}$/.test(b.day || '') && b.day <= today ? b.day : today;
      await ensureUser(uid);
      must(await admin.from('vigie_cash').insert({ user_id: uid, type: b.type, amount, day, note: 'Déclaré par vous (mouvement fait chez votre courtier)' }));
      await audit(uid, 'utilisateur', b.type === 'depot' ? 'versement' : 'retrait', null, { amount, day });
      return { ok: true };
    }
    case 'reglages': {
      const s = await ensureUser(uid); const patch: any = { updated_at: iso(nowMs()) };
      const num = (x: any, k: string) => { const n = Number(x); if (!(n >= 0) || !Number.isFinite(n)) throw new E('LIMITS', `Valeur invalide pour ${k}`, 400); return n; };
      if (b.limits || b.prefs) {
        const next: any = { ...(s.limits || {}) };
        for (const k of Object.keys(DEFAULT_LIMITS)) if (b.limits?.[k] != null && b.limits[k] !== '') next[k] = num(b.limits[k], k);
        if (b.prefs) {
          const p = { ...prefsOf(s) };
          for (const k of ['minScore', 'capitalRef', 'nbUS', 'nbMonde']) if (b.prefs[k] != null && b.prefs[k] !== '') p[k] = num(b.prefs[k], k);
          if (Array.isArray(b.prefs.regions)) { const ok = b.prefs.regions.filter((r: string) => r in REGION_CCY); if (!ok.length) throw new E('REGIONS', 'Choisissez au moins une région', 400); p.regions = ok; }
          p.minScore = Math.min(95, Math.max(0, p.minScore)); p.nbUS = Math.min(40, Math.max(0, Math.round(p.nbUS))); p.nbMonde = Math.min(20, Math.max(0, Math.round(p.nbMonde))); delete p.maxOpen;
          next.prefs = p;
        }
        patch.limits = next;
      }
      if (b.fees) { const f: any = {}; for (const k of ['fixed', 'pct', 'min']) f[k] = num(b.fees[k], k); patch.fees = f; }
      if (typeof b.paused === 'boolean') patch.paused = b.paused;
      must(await admin.from('vigie_settings').update(patch).eq('user_id', uid));
      await audit(uid, 'utilisateur', 'reglages', null, patch);
      return { ok: true };
    }
    case 'releve': {
      const fills = must(await admin.from('vigie_fills').select('*').eq('user_id', uid)) as any[];
      const cash = must(await admin.from('vigie_cash').select('*').eq('user_id', uid)) as any[];
      const pf = computePortfolio({ movements: cash.map((m: any) => ({ type: m.type, amount: Number(m.amount), day: m.day })), fills: core.fillsEUR(fills), prices: {} });
      const ecarts = core.reconcileDiffs({ ...pf, positions: Object.values(core.positionsCcy(core.fillsEUR(fills))).filter((p: any) => p.qty > 0) }, { cash: b.cash, positions: b.positions || {} });
      await audit(uid, 'utilisateur', 'rapprochement_releve', null, { ecarts });
      return { ecarts, at: iso(nowMs()) };
    }
    default: throw new E('ACTION', 'Action inconnue', 400);
  }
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
      return json(await scan({ forced: body.forced === true }));   // forced : balayage hors séance (mise en service, contrôle)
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
