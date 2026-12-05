// 5. Détection du contexte de marché — règles explicites et publiées dans le résultat.
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { closes, sma, slope, annualVol } from './indicators.js';
import { round2, percentile } from '../util.js';

export const REGIME_RULES = Object.freeze({
  volRatio: 1.5,      // forte volatilité si vol 20 j ≥ 1,5 × médiane de la vol 20 j sur 1 an
  slopeMin: 0.0005,   // pente MM50 sur 10 séances, par séance (≈ 0,5 % en 10 séances)
  text: [
    'Forte volatilité : volatilité 20 séances ≥ 1,5 × sa médiane sur 252 séances (prioritaire).',
    'Tendance haussière : pente de la MM50 > +0,05 %/séance ET clôture au-dessus de la MM50.',
    'Tendance baissière : pente de la MM50 < −0,05 %/séance ET clôture sous la MM50.',
    'Stagnation : aucun des cas précédents.',
  ],
});

export function classifyRegime(bars, rules = REGIME_RULES) {
  if (bars.length < 80) return { regime: 'indéterminé', raison: `Historique insuffisant (${bars.length} séances < 80)` };
  const cs = closes(bars);
  const vol = annualVol(cs, 20);
  const vols = [];
  for (let i = Math.max(21, cs.length - 252); i <= cs.length; i++) vols.push(annualVol(cs.slice(0, i), 20));
  const med = percentile(vols.filter((v) => v != null).sort((a, b) => a - b), 0.5);
  const m50 = sma(cs, 50); const s = slope(m50, 10); const last = cs.at(-1); const ma = m50.at(-1);
  const mesures = { volatilite20Pct: round2(vol * 100), medianeVol1anPct: round2(med * 100), penteMM50ParSeancePct: round2(s * 100 * 100) / 100, cloture: last, mm50: round2(ma) };
  if (vol >= rules.volRatio * med) return { regime: 'forte volatilité', regle: rules.text[0], mesures };
  if (s > rules.slopeMin && last > ma) return { regime: 'tendance haussière', regle: rules.text[1], mesures };
  if (s < -rules.slopeMin && last < ma) return { regime: 'tendance baissière', regle: rules.text[2], mesures };
  return { regime: 'stagnation', regle: rules.text[3], mesures };
}

export function runRegime(ctx, symbol) {
  const { market, now } = ctx;
  const asOf = market.lastDay();
  const bars = market.history(symbol, { to: asOf });
  const target = classifyRegime(bars);
  const bench = market.benchmark ? classifyRegime(market.history(market.benchmark(), { to: asOf })) : null;
  return skillResult({ id: 'regime', nom: 'Contexte de marché', statut: target.regime === 'indéterminé' ? 'partiel' : dataStatus(market), asOf, now,
    resultat: { symbol, ...target, marche: bench, regles: REGIME_RULES.text },
    sources: sourcesOf(market),
    limites: ['Règles simples à seuils fixes : un changement de régime n\'est détecté qu\'avec retard', 'Ne prédit pas la durée du régime'] });
}
