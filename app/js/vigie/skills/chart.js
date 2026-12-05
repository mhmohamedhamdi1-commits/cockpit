// 2. Analyse graphique multi-horizons : tendances, niveaux de prix et indicateurs.
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { closes, sma, ema, rsi, atr, slope, levels, weekly } from './indicators.js';
import { round2 } from '../util.js';

function trendOf(cs, n) {
  const m = sma(cs, n); const s = slope(m, Math.min(10, Math.floor(n / 4)));
  if (m.at(-1) == null || s == null) return { horizon: n, tendance: 'indéterminée' };
  const last = cs.at(-1);
  const t = s > 0.0003 && last > m.at(-1) ? 'haussière' : s < -0.0003 && last < m.at(-1) ? 'baissière' : 'neutre';
  return { horizon: n, mm: round2(m.at(-1)), pentePct: round2(s * 1000) / 10, tendance: t };
}

export function analyzeChart(bars) {
  const cs = closes(bars);
  const a = atr(bars, 14).at(-1);
  const lv = levels(bars.slice(-120));
  const wk = weekly(bars);
  return {
    dernier: bars.at(-1) ?? null,
    horizons: [
      { nom: 'Court terme (20 séances)', ...trendOf(cs, 20) },
      { nom: 'Moyen terme (50 séances)', ...trendOf(cs, 50) },
      { nom: 'Long terme (200 séances)', ...trendOf(cs, 200) },
      { nom: 'Hebdomadaire (20 semaines)', ...trendOf(closes(wk), 20) },
    ],
    indicateurs: { rsi14: round2(rsi(cs, 14).at(-1)), atr14: round2(a), atr14Pct: a ? round2((a / cs.at(-1)) * 100) : null, ema12: round2(ema(cs, 12).at(-1)), ema26: round2(ema(cs, 26).at(-1)) },
    niveaux: { supports: lv.supports.map((x) => ({ prix: round2(x.price), contacts: x.touches })), resistances: lv.resistances.map((x) => ({ prix: round2(x.price), contacts: x.touches })) },
    serie: bars.slice(-260).map((b, i, arr) => ({ day: b.day, c: b.c, v: b.v })),
    mm: { mm20: sma(cs, 20).slice(-260).map(round2), mm50: sma(cs, 50).slice(-260).map(round2), mm200: sma(cs, 200).slice(-260).map(round2) },
  };
}

export function runChart(ctx, symbol) {
  const { market, now } = ctx;
  const asOf = market.lastDay();
  const bars = market.history(symbol, { to: asOf });
  if (bars.length < 30) return skillResult({ id: 'chart', nom: 'Analyse graphique', statut: 'indisponible', asOf, now, raison: 'Historique insuffisant', sources: sourcesOf(market) });
  return skillResult({ id: 'chart', nom: 'Analyse graphique', statut: dataStatus(market), asOf, now, resultat: { symbol, ...analyzeChart(bars) },
    sources: sourcesOf(market),
    limites: ['Niveaux détectés par pivots (5 séances) sur 120 séances : indicatifs', 'Les indicateurs décrivent le passé, ils ne prédisent pas'] });
}
