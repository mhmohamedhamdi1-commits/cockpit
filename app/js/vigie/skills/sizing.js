// 7. Dimensionnement : quantité proposée selon liquidités, frais, risque et limites configurées.
import { skillResult } from './contract.js';
import { simFee } from '../fees.js';
import { round2 } from '../util.js';

export function sizePosition({ portfolio, symbol, price, invalidation = null, limits, fee = simFee }) {
  const V = portfolio.value;
  if (V == null || !(price > 0)) return { qty: 0, contrainte: 'Valeur du portefeuille ou cours indisponible', detail: {} };
  const held = portfolio.positions.find((p) => p.symbol === symbol);
  const heldValue = held?.value ?? 0;
  const detail = {};
  if (invalidation != null && invalidation < price) detail.risque = Math.floor((V * limits.riskPerTradePct / 100) / (price - invalidation));
  let qc = Math.max(0, Math.floor((portfolio.cash - limits.minCashReserve) / price));
  while (qc > 0 && qc * price + fee(qc * price, true) > portfolio.cash - limits.minCashReserve) qc--;
  detail.liquidites = qc;
  detail.limiteLigne = Math.max(0, Math.floor((V * limits.maxPositionPct / 100 - heldValue) / price));
  detail.limiteInvesti = Math.max(0, Math.floor((V * limits.maxInvestedPct / 100 - (portfolio.invested ?? 0)) / price));
  detail.montantMaxOrdre = Math.max(0, Math.floor(limits.maxOrderValue / price));
  const [contrainte, qty] = Object.entries(detail).sort((a, b) => a[1] - b[1])[0];
  const LBL = { risque: `risque max ${limits.riskPerTradePct} % du portefeuille jusqu'à l'invalidation`, liquidites: `liquidités disponibles (réserve ${limits.minCashReserve} conservée, frais inclus)`, limiteLigne: `limite par ligne ${limits.maxPositionPct} %`, limiteInvesti: `exposition totale max ${limits.maxInvestedPct} %`, montantMaxOrdre: `montant max par ordre ${limits.maxOrderValue}` };
  const value = qty * price;
  return { qty, contrainte: LBL[contrainte], detail, montant: round2(value), fraisEstimes: qty ? fee(value, true) : 0,
    risqueEnDevise: invalidation != null && qty ? round2(qty * (price - invalidation)) : null };
}

export function runSizing(ctx, args) {
  const r = sizePosition({ ...args, limits: ctx.limits });
  return skillResult({ id: 'sizing', nom: 'Dimensionnement', statut: ctx.portfolio.value == null ? 'indisponible' : 'fonctionnel', now: ctx.now, asOf: ctx.market.lastDay(),
    resultat: { symbol: args.symbol, prix: args.price, invalidation: args.invalidation, ...r },
    sources: [{ nom: 'Portefeuille Vigie (registre interne)', type: 'interne' }, { nom: 'Limites configurées par l\'utilisateur', type: 'interne' }],
    limites: ['Quantités entières uniquement (pas de fractions)', 'Frais selon le modèle de l\'adaptateur actif (hypothèse en simulation)', 'Le glissement de prix réel peut dépasser l\'estimation'] });
}
