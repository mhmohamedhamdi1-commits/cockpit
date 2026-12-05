// Vigie — outils déterministes partagés navigateur + Edge Function (aucune dépendance).

/** Arrondi monétaire au centime (demi vers l'extérieur), évite 0.1+0.2. */
export function round2(x) {
  if (x == null || Number.isNaN(x)) return null;
  return Math.sign(x) * Math.round(Math.abs(x) * 100 + 1e-9) / 100;
}
export function round4(x) {
  if (x == null || Number.isNaN(x)) return null;
  return Math.sign(x) * Math.round(Math.abs(x) * 10000 + 1e-9) / 10000;
}

/** Générateur pseudo-aléatoire reproductible (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r) {
  let u = 0, v = 0;
  while (u === 0) u = r();
  while (v === 0) v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
export function hashSeed(str) {
  let h = 2166136261;
  for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Sérialisation JSON canonique (clés triées) : base de l'empreinte immuable d'un ordre. */
export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined)
    .map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}

export const DAY = 86400000;
export const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
/** Date calendaire à Paris (AAAA-MM-JJ) : référence pour « aujourd'hui » côté utilisateur. */
export const parisDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
export function isWeekday(d) { const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w !== 0 && w !== 6; }
export function addDays(d, n) { return isoDay(Date.parse(d + 'T12:00:00Z') + n * DAY); }
/** Jours ouvrés (lun-ven) entre deux dates incluses — calendrier simplifié sans jours fériés. */
export function businessDays(from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isWeekday(d)) out.push(d);
  return out;
}

export const sum = (a) => a.reduce((s, x) => s + x, 0);
export const mean = (a) => (a.length ? sum(a) / a.length : null);
export function stdev(a) {
  if (a.length < 2) return null;
  const m = mean(a);
  return Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1));
}
export function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
export const median = (a) => percentile([...a].sort((x, y) => x - y), 0.5);
