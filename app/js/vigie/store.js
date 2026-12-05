// Vigie — état de la brique dans Finance : lecture directe des tables vigie_* (RLS : ses lignes, aal2),
// écritures UNIQUEMENT via l'Edge Function « vigie ». Indépendant du moteur de synchro de Finance.
import { sb } from '../supa.js';
import { emit } from '../state.js';
import { makeMarket } from './market.js';
import { computePortfolio, valuationSeries, periodPerformance, periodStarts } from './ledger.js';
import { DEFAULT_LIMITS, SIM_FEES } from './config.js';
import { setFeeModel } from './fees.js';
import { businessDays } from './util.js';

export const V = { loaded: false, loading: false, error: '', tab: 'decider', symbol: null, rows: null, d: null, busy: false, releve: null, at: 0 };

async function all(q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
const one = async (p) => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };

/** Appel de l'Edge Function (seul chemin d'écriture). Les erreurs métier remontent avec leur code. */
export async function call(action, body = {}) {
  const { data, error } = await sb.functions.invoke('vigie', { body: { action, ...body } });
  if (error) {
    let msg = error.message || 'Service Vigie indisponible', code = null;
    try { const j = await error.context.json(); msg = j.error || msg; code = j.code || null; } catch { /* réponse non JSON */ }
    const e = new Error(msg); e.code = code; throw e;
  }
  return data;
}

export async function load({ init = false } = {}) {
  if (V.loading) return;
  V.loading = true; V.error = ''; emit();
  try {
    if (init || !V.loaded) await call('etat').then((r) => { V.etat = r; });
    const [settings, watchlist, cash, fills, orders, audit] = await Promise.all([
      one(sb.from('vigie_settings').select('*').maybeSingle()),
      one(sb.from('vigie_watchlist').select('symbol,benchmark')),
      one(sb.from('vigie_cash').select('*').order('day')),
      all(() => sb.from('vigie_fills').select('*').order('created_at')),
      one(sb.from('vigie_orders').select('*').order('created_at', { ascending: false }).limit(300)),
      one(sb.from('vigie_audit').select('*').order('at', { ascending: false }).limit(80)),
    ]);
    const ids = orders.map((o) => o.id);
    const versions = ids.length ? await all(() => sb.from('vigie_order_versions').select('*').in('order_id', ids)) : [];
    const symbols = [...new Set([...watchlist.map((w) => w.symbol), ...fills.map((f) => f.symbol)])];
    const instruments = symbols.length ? await one(sb.from('vigie_instruments').select('*').in('symbol', symbols)) : [];
    const barsRows = symbols.length ? await all(() => sb.from('vigie_bars').select('symbol,day,o,h,l,c,v').in('symbol', symbols).order('symbol').order('day')) : [];
    V.rows = { settings, watchlist, cash, fills, orders, audit, versions, instruments, barsRows };
    derive();
    V.loaded = true; V.at = Date.now();
  } catch (e) { V.error = e.message || String(e); }
  V.loading = false; emit();
}

/** Calculs dans le navigateur avec les mêmes modules que le serveur. */
export function derive() {
  const r = V.rows;
  const limits = { ...DEFAULT_LIMITS, ...(r.settings?.limits || {}) };
  setFeeModel({ ...SIM_FEES, ...(r.settings?.fees || {}) });
  const bars = {};
  for (const b of r.barsRows) (bars[b.symbol] ||= []).push({ day: b.day, o: Number(b.o), h: Number(b.h), l: Number(b.l), c: Number(b.c), v: Number(b.v) });
  const bench = new Set(r.watchlist.filter((w) => w.benchmark).map((w) => w.symbol));
  const inWl = new Set(r.watchlist.map((w) => w.symbol));
  const market = makeMarket({ instruments: r.instruments.map((i) => ({ ...i, benchmark: bench.has(i.symbol), suivi: inWl.has(i.symbol) })), bars });
  const movements = r.cash.map((m) => ({ type: m.type, amount: Number(m.amount), day: m.day, created_at: Date.parse(m.created_at) }));
  const fills = r.fills.map((f) => ({ ...f, qty: Number(f.qty), price: Number(f.price), fees: Number(f.fees), at: Date.parse(f.created_at) }));
  const symbols = market.instruments().map((i) => i.symbol);
  const quotes = Object.fromEntries(symbols.map((s) => [s, market.quote(s)]));
  const portfolio = computePortfolio({ movements, fills, prices: Object.fromEntries(symbols.map((s) => [s, quotes[s].price])) });
  const vers = new Map(r.versions.map((v) => [`${v.order_id}:${v.version}`, v]));
  const orders = r.orders.map((o) => { const v = vers.get(`${o.id}:${o.version}`); return { ...o, payload: v?.payload, versionHash: v?.hash, fills: fills.filter((f) => f.order_id === o.id) }; });
  V.d = { limits, market, portfolio, quotes, orders, movements, fills, ctx: { market, now: Date.now(), limits, portfolio, ordersToday: 0 } };
}

/** Série de valeur quotidienne + performances par période (TWR, hors effet des apports). */
export function performance() {
  const { movements, fills, market } = V.d;
  const first = [...movements.map((m) => m.day), ...fills.map((f) => f.day)].sort()[0];
  if (!first) return { series: [], periods: [] };
  const today = market.lastDay();
  const days = businessDays(first, today);
  const syms = [...new Set(fills.map((f) => f.symbol))];
  const closeOn = (day) => Object.fromEntries(syms.map((s) => [s, market.history(s, { to: day }).at(-1)?.c ?? null]));
  const series = valuationSeries({ movements, fills, days, closeOn });
  const periods = Object.entries(periodStarts(today)).map(([k, from]) => ({ periode: k, ...periodPerformance(series, from < first ? first : from, today) }));
  return { series, periods };
}

export const pending = () => (V.d ? V.d.orders.filter((o) => o.status === 'propose').length + V.d.orders.filter((o) => ['approuve', 'partiel'].includes(o.status)).length : 0);

/** Exécute une action serveur puis recharge ; renvoie la réponse ou lève l'erreur. */
export async function act(action, body) {
  V.busy = true; emit();
  try { const r = await call(action, body); await load(); return r; }
  finally { V.busy = false; emit(); }
}
