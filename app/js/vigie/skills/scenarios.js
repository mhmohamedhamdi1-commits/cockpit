// 11. Time Machine — scénarios : distribution d'issues SIMULÉES et sensibilité (frais, volatilité, choc).
// Ce sont des simulations par rééchantillonnage du passé, pas des probabilités fiables de gain futur.
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { closes, logReturns } from './indicators.js';
import { rng, round2, percentile, mean, hashSeed } from '../util.js';

function runPaths(rets, { horizon, paths, seed, volMult = 1, shock = 0, roundTripFeePct = 0 }) {
  const r = rng(seed), m = mean(rets);
  const out = [];
  for (let p = 0; p < paths; p++) {
    let lr = Math.log(1 + shock);
    for (let d = 0; d < horizon; d++) { const x = rets[Math.floor(r() * rets.length)]; lr += m + (x - m) * volMult; }
    out.push((Math.exp(lr) - 1) * 100 - roundTripFeePct);
  }
  out.sort((a, b) => a - b);
  return { p5: round2(percentile(out, 0.05)), p25: round2(percentile(out, 0.25)), mediane: round2(percentile(out, 0.5)), p75: round2(percentile(out, 0.75)), p95: round2(percentile(out, 0.95)),
    partSousMoins10Pct: round2(out.filter((x) => x < -10).length / out.length * 100) };
}

export function scenarios(market, { symbol, horizon = 60, paths = 2000, lookback = 500, roundTripFeePct = 0.3 }) {
  const cs = closes(market.history(symbol, { to: market.lastDay() })).slice(-lookback - 1);
  if (cs.length < 60) return { erreur: 'Historique insuffisant (60 séances minimum)' };
  const rets = logReturns(cs);
  const seed = hashSeed(symbol + market.lastDay());
  const base = { horizon, paths, seed, roundTripFeePct };
  return {
    symbol, horizonSeances: horizon, simulations: paths, historiqueUtilise: rets.length + ' rendements journaliers',
    scenarios: [
      { nom: 'Référence (rééchantillonnage du passé)', ...runPaths(rets, base) },
      { nom: 'Frais doublés', ...runPaths(rets, { ...base, roundTripFeePct: roundTripFeePct * 2 }) },
      { nom: 'Volatilité × 1,5', ...runPaths(rets, { ...base, volMult: 1.5 }) },
      { nom: 'Choc de marché −20 % au départ', ...runPaths(rets, { ...base, shock: -0.2 }) },
    ],
    lecture: 'Rendements en % sur l\'horizon, frais aller-retour déduits. P5 = 5 % des simulations font pire. Ce ne sont PAS des probabilités de gain futur.',
  };
}

export function runScenarios(ctx, args) {
  const r = scenarios(ctx.market, args);
  return skillResult({ id: 'scenarios', nom: 'Time Machine — scénarios', statut: r.erreur ? 'indisponible' : dataStatus(ctx.market), asOf: ctx.market.lastDay(), now: ctx.now, resultat: r, raison: r.erreur ?? null,
    sources: sourcesOf(ctx.market),
    limites: ['Avec peu d\'historique (source gratuite : environ 100 séances), les résultats sont très fragiles', 'Suppose que les rendements passés sont représentatifs (souvent faux)', 'Rendements tirés indépendamment : ignore les regroupements de volatilité', 'Simulations, pas des prévisions'] });
}
