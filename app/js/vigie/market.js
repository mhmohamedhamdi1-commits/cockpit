// Vigie — vue « marché » construite à partir des lignes chargées (vigie_instruments + vigie_bars).
// Même interface que dans l'application Vigie d'origine : les 12 modules d'analyse l'utilisent tels quels.
// Utilisée dans le navigateur ET dans l'Edge Function (aucune dépendance).
import { isWeekday, addDays } from './util.js';

export const AV_SOURCE = Object.freeze({ id: 'alphavantage', nom: 'Alpha Vantage (offre gratuite)', type: 'clôture', url: 'https://www.alphavantage.co/documentation/' });

/** Date calendaire à Paris (AAAA-MM-JJ). */
export const parisDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
export const parisHour = (t) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: 'numeric', hourCycle: 'h23' }).format(t));
/** Dernier jour ouvré (lun-ven, sans jours fériés) à Paris. */
export function lastBusinessDay(t) { let d = parisDay(t); while (!isWeekday(d)) d = addDays(d, -1); return d; }
/** Séance dont la clôture est attendue : celle du jour après 18 h (Paris), sinon la précédente. */
export function expectedCloseDay(t) {
  if (parisHour(t) >= 18) return lastBusinessDay(t);
  let d = addDays(parisDay(t), -1); while (!isWeekday(d)) d = addDays(d, -1); return d;
}

export function quoteFromBar(symbol, b) {
  if (!b) return { symbol, price: null, ts: null, freshness: 'indisponible', label: 'Indisponible (pas encore de cours)', source: AV_SOURCE.nom };
  const [y, m, d] = b.day.split('-');
  return { symbol, price: Number(b.c), ts: Date.parse(b.day + 'T16:35:00Z'), day: b.day, freshness: 'cloture', label: `Clôture du ${d}/${m}/${y} (Alpha Vantage)`, source: AV_SOURCE.nom };
}

/**
 * instruments : [{ symbol, name, type, currency, exchange, isin, benchmark }]
 * bars : { [symbol]: [{ day, o, h, l, c, v }] } triées par date croissante
 */
export function makeMarket({ instruments = [], bars = {}, now = () => Date.now() }) {
  const by = new Map(instruments.map((i) => [i.symbol, { sector: null, ...i, isin: i.isin ?? null, benchmark: !!i.benchmark }]));
  const series = (s) => bars[s] ?? [];
  return {
    meta: { id: 'alphavantage', label: 'Cours réels de clôture (Alpha Vantage, gratuit)', kind: 'reel', source: AV_SOURCE, capabilities: { news: false, events: false } },
    instruments: () => [...by.values()],
    instrument: (s) => by.get(s) ?? null,
    benchmark: () => [...by.values()].find((i) => i.benchmark)?.symbol ?? null,
    lastDay: () => lastBusinessDay(now()),
    history(symbol, { to = null, from = null } = {}) { return series(symbol).filter((b) => (!to || b.day <= to) && (!from || b.day >= from)); },
    quote: (symbol) => quoteFromBar(symbol, series(symbol).at(-1)),
    news: () => [],
    events: () => [],
  };
}
