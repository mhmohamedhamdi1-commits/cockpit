// Indicateurs techniques purs (entrée : barres {day,o,h,l,c,v} triées par date croissante).
import { mean, stdev } from '../util.js';

export const closes = (bars) => bars.map((b) => b.c);
export function sma(xs, n) { return xs.map((_, i) => (i + 1 < n ? null : mean(xs.slice(i + 1 - n, i + 1)))); }
export function ema(xs, n) {
  const k = 2 / (n + 1); let e = null;
  return xs.map((x, i) => { if (i + 1 < n) return null; e = e == null ? mean(xs.slice(0, n)) : x * k + e * (1 - k); return e; });
}
export function rsi(xs, n = 14) {
  const out = Array(xs.length).fill(null); let g = 0, l = 0;
  for (let i = 1; i < xs.length; i++) {
    const d = xs[i] - xs[i - 1];
    if (i <= n) { g += Math.max(d, 0); l += Math.max(-d, 0); if (i === n) { g /= n; l /= n; out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } continue; }
    g = (g * (n - 1) + Math.max(d, 0)) / n; l = (l * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }
  return out;
}
export function atr(bars, n = 14) {
  const tr = bars.map((b, i) => (i === 0 ? b.h - b.l : Math.max(b.h - b.l, Math.abs(b.h - bars[i - 1].c), Math.abs(b.l - bars[i - 1].c))));
  return sma(tr, n);
}
export function logReturns(xs) { const r = []; for (let i = 1; i < xs.length; i++) r.push(Math.log(xs[i] / xs[i - 1])); return r; }
/** Volatilité annualisée sur les n derniers rendements (252 séances). */
export function annualVol(xs, n = 20) { const r = logReturns(xs).slice(-n); const s = stdev(r); return s == null ? null : s * Math.sqrt(252); }
/** Pente relative (par séance) d'une moyenne mobile sur k séances. */
export function slope(series, k = 10) {
  const a = series.at(-1), b = series.at(-1 - k);
  return a == null || b == null ? null : (a / b - 1) / k;
}
/** Niveaux : plus-hauts / plus-bas locaux (pivots de largeur w) regroupés à ±tol %. */
export function levels(bars, w = 5, tol = 0.015, max = 3) {
  const piv = [];
  for (let i = w; i < bars.length - w; i++) {
    const win = bars.slice(i - w, i + w + 1);
    if (bars[i].h === Math.max(...win.map((b) => b.h))) piv.push({ type: 'résistance', price: bars[i].h, day: bars[i].day });
    if (bars[i].l === Math.min(...win.map((b) => b.l))) piv.push({ type: 'support', price: bars[i].l, day: bars[i].day });
  }
  const last = bars.at(-1)?.c;
  const groups = [];
  for (const p of piv) {
    const g = groups.find((x) => Math.abs(x.price / p.price - 1) < tol);
    if (g) { g.touches++; g.price = (g.price * (g.touches - 1) + p.price) / g.touches; g.lastDay = p.day; } else groups.push({ price: p.price, touches: 1, lastDay: p.day });
  }
  const supports = groups.filter((g) => g.price < last).sort((a, b) => b.price - a.price).slice(0, max);
  const resistances = groups.filter((g) => g.price > last).sort((a, b) => a.price - b.price).slice(0, max);
  return { supports, resistances };
}
/** Regroupe des barres journalières en hebdomadaires (semaine ISO approximée par lundi). */
export function weekly(bars) {
  const out = [];
  for (const b of bars) {
    const d = new Date(b.day + 'T12:00:00Z'); const monday = new Date(d - ((d.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
    const w = out.at(-1);
    if (w && w.week === monday) { w.h = Math.max(w.h, b.h); w.l = Math.min(w.l, b.l); w.c = b.c; w.v += b.v; w.day = b.day; }
    else out.push({ week: monday, day: b.day, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
  }
  return out;
}
export function maxDrawdown(values) {
  let peak = -Infinity, mdd = 0;
  for (const v of values) { if (v == null) continue; peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1); }
  return mdd;
}
