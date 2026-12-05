// 6. Timing d'entrée et de sortie : zone de prix, conditions de déclenchement, horizon, scénario d'invalidation.
// Il s'agit de conditions vérifiables, pas d'une prédiction du « meilleur moment ».
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { closes, sma, atr, rsi, levels } from './indicators.js';
import { classifyRegime } from './regime.js';
import { round2 } from '../util.js';

export function timingPlan(bars, { held = false } = {}) {
  const cs = closes(bars); const c = cs.at(-1);
  const a = atr(bars, 14).at(-1); const m20 = sma(cs, 20).at(-1); const m50 = sma(cs, 50).at(-1); const r = rsi(cs, 14).at(-1);
  const { supports, resistances } = levels(bars.slice(-120));
  const s1 = supports[0]?.price ?? null, r1 = resistances[0]?.price ?? null;
  const reg = classifyRegime(bars);
  const base = { regime: reg.regime, cours: c, atr14: round2(a), horizonSeances: 20 };
  if (held) {
    const stop = round2(Math.min(m50 ?? c, s1 ?? c) - 0.5 * a);
    const exitNow = c < stop || reg.regime === 'tendance baissière';
    return { ...base, sens: exitNow ? 'vente' : null, declencheur: `Sortie si clôture < ${stop} (MM50/support − 0,5 ATR) ou si le contexte devient « tendance baissière »`, declencheurAtteint: exitNow, invalidation: null, niveauSortie: stop, objectif: r1 ? round2(r1) : null };
  }
  if (reg.regime === 'tendance haussière') {
    const lo = round2(m20 - 0.5 * a), hi = round2(m20 + 0.5 * a);
    const inv = round2(Math.min(m50, s1 ?? m50) - 0.5 * a);
    const ok = c >= lo && c <= hi * 1.01 && r < 70;
    return { ...base, sens: 'achat', zone: { bas: lo, haut: hi }, declencheur: `Cours dans la zone [${lo} ; ${hi}] autour de la MM20 et RSI14 < 70 (actuel ${round2(r)})`, declencheurAtteint: ok, invalidation: inv, objectif: round2(r1 && r1 > c ? r1 : c + 2 * (c - inv)) };
  }
  if (reg.regime === 'stagnation' && s1) {
    const lo = round2(s1), hi = round2(s1 + 0.6 * a), inv = round2(s1 - a);
    const ok = c >= lo && c <= hi && cs.at(-1) > cs.at(-2);
    return { ...base, sens: 'achat', zone: { bas: lo, haut: hi }, declencheur: `Rebond confirmé près du support ${lo} : clôture dans [${lo} ; ${hi}] et en hausse sur la veille`, declencheurAtteint: ok, invalidation: inv, objectif: r1 ? round2(r1) : null };
  }
  return { ...base, sens: null, declencheur: `Aucune entrée proposée en contexte « ${reg.regime} »`, declencheurAtteint: false, invalidation: null };
}

export function runTiming(ctx, symbol, { held = false } = {}) {
  const { market, now } = ctx;
  const asOf = market.lastDay();
  const bars = market.history(symbol, { to: asOf });
  if (bars.length < 80) return skillResult({ id: 'timing', nom: 'Timing d\'entrée et de sortie', statut: 'indisponible', asOf, now, raison: 'Historique insuffisant', sources: sourcesOf(market) });
  return skillResult({ id: 'timing', nom: 'Timing d\'entrée et de sortie', statut: dataStatus(market), asOf, now, resultat: { symbol, ...timingPlan(bars, { held }) },
    sources: sourcesOf(market),
    limites: ['Conditions évaluées sur clôtures journalières', 'Le scénario d\'invalidation n\'est PAS un ordre stop : aucun ordre de protection n\'est créé sans votre approbation', 'Personne ne connaît le meilleur moment à l\'avance'] });
}
