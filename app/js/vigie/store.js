// Vigie — état de la brique : lecture directe des tables vigie_* (RLS : ses lignes + données de marché, aal2),
// écritures UNIQUEMENT via l'Edge Function « vigie ». Cours en direct rafraîchis toutes les 30 s quand l'écran est ouvert.
import { sb } from '../supa.js';
import { emit } from '../state.js';
import { computePortfolio, valuationSeries, periodPerformance, periodStarts } from './ledger.js';
import { DEFAULT_LIMITS, SIM_FEES } from './config.js';
import { setFeeModel } from './fees.js';
import { fillsEUR, positionsCcy } from './orders-core.js';
import { businessDays } from './util.js';

export const INDEX_SYMS = ['^GSPC', '^NDX', '^STOXX50E', '^VIX'];
export const V = { loaded: false, loading: false, error: '', tab: null, rows: null, d: null, busy: false, live: {}, fx: { EUR: 1 }, liveAt: 0, form: {}, open: {}, series: {}, releve: null, etat: null };

async function all(q) {
  const out = [];
  for (let from = 0; ; from += 1000) { const { data, error } = await q().range(from, from + 999); if (error) throw new Error(error.message); out.push(...data); if (data.length < 1000) break; }
  return out;
}
const one = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };

export async function call(action, body = {}) {
  const { data, error } = await sb.functions.invoke('vigie', { body: { action, ...body } });
  if (error) {
    let msg = error.message || 'Service Vigie indisponible', code = null;
    try { const j = await error.context.json(); msg = j.error || msg; code = j.code || null; } catch { /* non JSON */ }
    const e = new Error(msg); e.code = code; throw e;
  }
  return data;
}

export async function load({ init = false } = {}) {
  if (V.loading) return;
  V.loading = true; V.error = ''; emit();
  try {
    if (init || !V.loaded) V.etat = await call('etat');
    const [settings, cash, fills, orders, audit, opps, scans] = await Promise.all([
      one(sb.from('vigie_settings').select('*').maybeSingle()),
      one(sb.from('vigie_cash').select('*').order('day')),
      all(() => sb.from('vigie_fills').select('*').order('created_at')),
      one(sb.from('vigie_orders').select('*').order('created_at', { ascending: false }).limit(300)),
      one(sb.from('vigie_audit').select('*').order('at', { ascending: false }).limit(80)),
      one(sb.from('vigie_opportunities').select('symbol,score,region,analysis,quote,updated_at').eq('status', 'active').order('score', { ascending: false }).limit(40)),
      one(sb.from('vigie_scans').select('*').order('at', { ascending: false }).limit(12)),
    ]);
    const ids = orders.map((o) => o.id);
    const versions = ids.length ? await all(() => sb.from('vigie_order_versions').select('*').in('order_id', ids)) : [];
    const held = [...new Set(fills.map((f) => f.symbol))];
    const instruments = held.length ? await one(sb.from('vigie_instruments').select('symbol,name,currency,exchange,region,quote,quote_at').in('symbol', held)) : [];
    V.rows = { settings, cash, fills, orders, audit, versions, opps, scans, instruments };
    derive();
    V.loaded = true;
  } catch (e) { V.error = e.message || String(e); }
  V.loading = false; emit();
}

export const DEFAULT_REGIONS = ['us', 'fr', 'de', 'nl', 'gb', 'ch', 'it', 'es', 'ca', 'jp', 'au', 'hk'];
export const prefsOf = (s) => {
  const saved = (s?.limits || {}).prefs; const p = { minScore: 0, capitalRef: 10000, nbUS: 15, nbMonde: 5, regions: DEFAULT_REGIONS, ...(saved || {}) };
  if (saved && saved.nbUS == null) { p.minScore = 0; p.regions = DEFAULT_REGIONS; }
  return p;
};

/** Cours affiché : direct si disponible, sinon dernière photographie du balayage. */
export function quoteOf(sym) {
  return V.live[sym] ?? V.rows?.instruments.find((i) => i.symbol === sym)?.quote ?? V.rows?.opps.find((o) => o.symbol === sym)?.quote ?? null;
}
export const fxOf = (cur) => (cur === 'EUR' || !cur ? 1 : V.fx[cur] ?? null);

export function derive() {
  const r = V.rows;
  const limits = { ...DEFAULT_LIMITS, ...(r.settings?.limits || {}) }; delete limits.prefs;
  setFeeModel({ ...SIM_FEES, ...(r.settings?.fees || {}) });
  const movements = r.cash.map((m) => ({ type: m.type, amount: Number(m.amount), day: m.day, created_at: Date.parse(m.created_at) }));
  const fe = fillsEUR(r.fills.map((f) => ({ ...f, at: Date.parse(f.created_at) })));
  const pos = positionsCcy(fe);
  const prices = {};
  for (const s of Object.keys(pos)) { const q = quoteOf(s); const fx = q ? fxOf(q.currency) : null; prices[s] = q?.price && fx ? q.price * fx : null; }
  const portfolio = computePortfolio({ movements, fills: fe, prices });
  const vers = new Map(r.versions.map((v) => [`${v.order_id}:${v.version}`, v]));
  const orders = r.orders.map((o) => { const v = vers.get(`${o.id}:${o.version}`); return { ...o, payload: v?.payload, versionHash: v?.hash }; });
  V.d = { limits, prefs: prefsOf(r.settings), portfolio, pos, orders, movements, fills: fe, open: orders.filter((o) => o.status === 'propose') };
}

/** Symboles dont le cours est suivi en direct : propositions ouvertes, positions, indices. */
export function liveSymbols() {
  if (!V.d) return INDEX_SYMS;
  return [...new Set([...V.d.open.map((o) => o.symbol), ...Object.entries(V.d.pos).filter(([, p]) => p.qty > 0).map(([s]) => s), ...INDEX_SYMS])];
}

/** Rafraîchit les cours en direct (sans redessiner l'écran : seules les zones de cours sont mises à jour). */
export async function refreshLive() {
  try {
    const r = await call('cours', { symbols: liveSymbols() });
    for (const q of r.cours) V.live[q.symbol] = q;
    V.fx = { ...V.fx, ...r.fx }; V.liveAt = Date.now();
    if (V.rows) derive();
    return true;
  } catch { return false; }
}

export async function loadSeries(sym) {
  if (V.series[sym]) return V.series[sym];
  const row = await one(sb.from('vigie_series').select('bars').eq('symbol', sym).maybeSingle());
  const p = row?.bars; V.series[sym] = p ? p.d.map((d, i) => ({ day: d, o: p.o[i], h: p.h[i], l: p.l[i], c: p.c[i], v: p.v[i] })) : [];
  return V.series[sym];
}

/** Courbe de valeur (clôtures des titres converties au taux du jour : approximation affichée comme telle). */
export async function performance() {
  const { movements, fills } = V.d;
  const first = [...movements.map((m) => m.day), ...fills.map((f) => f.day)].sort()[0];
  if (!first) return { series: [], periods: [] };
  const syms = [...new Set(fills.map((f) => f.symbol))];
  const ser = Object.fromEntries(await Promise.all(syms.map(async (s) => [s, await loadSeries(s)])));
  const cur = Object.fromEntries(syms.map((s) => [s, fills.find((f) => f.symbol === s)?.currency || 'EUR']));
  const today = new Date().toISOString().slice(0, 10);
  const days = businessDays(first, today);
  const closeOn = (day) => Object.fromEntries(syms.map((s) => { const b = ser[s].filter((x) => x.day <= day).at(-1); const fx = fxOf(cur[s]); return [s, b && fx ? b.c * fx : null]; }));
  const series = valuationSeries({ movements, fills, days, closeOn });
  const periods = Object.entries(periodStarts(today)).map(([k, from]) => ({ periode: k, ...periodPerformance(series, from < first ? first : from, today) }));
  return { series, periods };
}

export const pending = () => (V.d ? V.d.open.length : 0);

export async function act(action, body) {
  V.busy = true; emit();
  try { const r = await call(action, body); await load(); return r; }
  finally { V.busy = false; emit(); }
}
