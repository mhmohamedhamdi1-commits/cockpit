// Calculs de portefeuille déterministes (prix de revient moyen pondéré, frais inclus).
// Les apports (dépôts − retraits) ne sont JAMAIS comptés comme du rendement.
import { round2, round4, addDays } from './util.js';

/** État du portefeuille à partir des mouvements de trésorerie et des exécutions (triés ou non). */
export function computePortfolio({ movements = [], fills = [], prices = {}, upTo = null }) {
  const evs = [
    ...movements.filter((m) => !upTo || m.day <= upTo).map((m) => ({ k: 'm', day: m.day, at: m.created_at ?? 0, m })),
    ...fills.filter((f) => !upTo || f.day <= upTo).map((f) => ({ k: 'f', day: f.day, at: f.at ?? 0, f })),
  ].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.at - b.at));
  let cash = 0, deposits = 0, withdrawals = 0, realized = 0, fees = 0;
  const pos = new Map();
  for (const e of evs) {
    if (e.k === 'm') {
      if (e.m.type === 'depot') { cash += e.m.amount; deposits += e.m.amount; }
      else { cash -= e.m.amount; withdrawals += e.m.amount; }
      continue;
    }
    const f = e.f;
    const p = pos.get(f.symbol) ?? { symbol: f.symbol, qty: 0, cost: 0, realized: 0, fees: 0 };
    fees += f.fees; p.fees += f.fees;
    if (f.side === 'achat') {
      cash -= f.qty * f.price + f.fees;
      p.cost += f.qty * f.price + f.fees; p.qty += f.qty;
    } else {
      if (f.qty > p.qty + 1e-9) throw new Error(`Vente supérieure à la position sur ${f.symbol}`);
      const avg = p.qty ? p.cost / p.qty : 0;
      const out = avg * f.qty;
      const r = f.qty * f.price - f.fees - out;
      cash += f.qty * f.price - f.fees;
      realized += r; p.realized += r; p.cost -= out; p.qty -= f.qty;
      if (Math.abs(p.qty) < 1e-9) { p.qty = 0; p.cost = 0; }
    }
    pos.set(f.symbol, p);
  }
  let unrealized = 0, invested = 0, missing = [];
  const positions = [...pos.values()].map((p) => {
    const price = prices[p.symbol] ?? null;
    const value = p.qty === 0 ? 0 : price == null ? null : p.qty * price;
    if (p.qty !== 0 && value == null) missing.push(p.symbol);
    const unr = value == null ? null : value - p.cost;
    if (unr != null) unrealized += unr;
    if (value != null) invested += value;
    return { symbol: p.symbol, qty: p.qty, avgCost: p.qty ? round4(p.cost / p.qty) : null, costBasis: round2(p.cost), price, value: round2(value), unrealized: round2(unr), realized: round2(p.realized), fees: round2(p.fees) };
  });
  const complete = missing.length === 0;
  const value = complete ? cash + invested : null;
  const open = positions.filter((p) => p.qty !== 0);
  for (const p of open) p.weightPct = value ? round2((p.value / value) * 100) : null;
  return {
    cash: round2(cash), deposits: round2(deposits), withdrawals: round2(withdrawals), netContributions: round2(deposits - withdrawals),
    realized: round2(realized), unrealized: complete ? round2(unrealized) : null, fees: round2(fees),
    invested: complete ? round2(invested) : null, value: round2(value),
    gain: complete ? round2(value - (deposits - withdrawals)) : null,
    positions: open, closedPositions: positions.filter((p) => p.qty === 0), missingPrices: missing,
  };
}

/**
 * Série de valeur quotidienne + rendement pondéré par le temps (TWR).
 * Convention : flux (dépôt/retrait) réputés reçus en DÉBUT de journée.
 * r_j = V_j / (V_{j-1} + F_j) − 1 ; TWR = Π(1 + r_j) − 1. Les frais sont déjà déduits de V.
 */
export function valuationSeries({ movements, fills, closeOn, days }) {
  const out = [];
  let prevV = 0, idx = 1;
  for (const day of days) {
    const pf = computePortfolio({ movements, fills, upTo: day, prices: closeOn(day) });
    const flow = movements.filter((m) => m.day === day).reduce((s, m) => s + (m.type === 'depot' ? m.amount : -m.amount), 0);
    if (pf.value == null) { out.push({ day, value: null, flow, netContributions: pf.netContributions, index: null }); continue; }
    const base = prevV + flow;
    const r = base > 0 ? pf.value / base - 1 : 0;
    idx *= 1 + r;
    out.push({ day, value: pf.value, flow: round2(flow), netContributions: pf.netContributions, dailyReturn: round4(r), index: idx });
    prevV = pf.value;
  }
  return out;
}

/** Performance d'une période [from, to] à partir de la série : TWR chaîné et gain en devise hors apports. */
export function periodPerformance(series, from, to) {
  const inP = series.filter((s) => s.day >= from && s.day <= to);
  const before = series.filter((s) => s.day < from && s.index != null).at(-1);
  const last = inP.filter((s) => s.index != null).at(-1);
  if (!last) return { from, to, twrPct: null, gain: null, flows: null };
  if (inP.some((s) => s.value == null)) return { from, to, twrPct: null, gain: null, flows: null, reason: 'cours manquants sur la période' };
  const startIdx = before?.index ?? 1, startV = before?.value ?? 0;
  const flows = inP.reduce((s, x) => s + x.flow, 0);
  return { from, to, twrPct: round2((last.index / startIdx - 1) * 100), gain: round2(last.value - startV - flows), flows: round2(flows) };
}

export function periodStarts(today) {
  const y = today.slice(0, 4);
  return { '1M': addDays(today, -30), '3M': addDays(today, -91), 'YTD': `${y}-01-01`, '1A': addDays(today, -365), 'Origine': '0000-01-01' };
}
