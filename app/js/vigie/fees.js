// Modèle de frais utilisé pour les ESTIMATIONS (dimensionnement, coûts affichés, backtests).
// Réglable par l'utilisateur dans Réglages (frais de SON courtier). Les frais réels sont ceux qu'il saisit.
import { SIM_FEES } from './config.js';
import { round2 } from './util.js';

let model = { fixed: SIM_FEES.fixed, pct: SIM_FEES.pct, min: SIM_FEES.min };

export function setFeeModel(m) {
  const n = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
  model = { fixed: n(m?.fixed, model.fixed), pct: n(m?.pct, model.pct), min: n(m?.min, model.min) };
  return model;
}
export const getFeeModel = () => ({ ...model });
export const feeLabel = () => `${model.fixed.toLocaleString('fr-FR')} € + ${model.pct.toLocaleString('fr-FR')} % (minimum ${model.min.toLocaleString('fr-FR')} €)`;

export function simFee(value, isFirstFill = true) {
  const variable = value * model.pct / 100;
  if (!isFirstFill) return round2(variable);
  return round2(Math.max(model.min, model.fixed + variable));
}
