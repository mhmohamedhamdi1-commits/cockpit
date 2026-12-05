// 8. Risque du portefeuille : exposition totale, concentration, limites par ligne.
// checkOrder() est appelé à la proposition, à l'approbation ET juste avant l'envoi ; il peut BLOQUER.
import { skillResult } from './contract.js';
import { simFee } from '../fees.js';
import { round2 } from '../util.js';

export function checkOrder({ order, portfolio, limits, price, ordersToday = 0, instrument = null, fee = simFee }) {
  const blocks = [], warnings = [];
  const V = portfolio.value;
  if (instrument && !['action', 'etf'].includes(instrument.type)) blocks.push('Instrument hors périmètre (actions et ETF uniquement)');
  if (!Number.isInteger(order.qty) || order.qty <= 0) blocks.push('Quantité invalide (entier strictement positif requis)');
  if (!(price > 0)) blocks.push('Cours indisponible : impossible d\'évaluer le risque');
  if (V == null) blocks.push('Valeur du portefeuille indisponible (cours manquants) : contrôle impossible');
  if (ordersToday >= limits.maxOrdersPerDay) blocks.push(`Limite d'ordres du jour atteinte (${limits.maxOrdersPerDay})`);
  if (blocks.length) return { ok: false, blocks, warnings, apres: null };

  const execPrice = order.type === 'limite' ? order.limitPrice : price;
  const value = order.qty * execPrice;
  const fees = fee(value, true);
  const held = portfolio.positions.find((p) => p.symbol === order.symbol);
  const heldQty = held?.qty ?? 0, heldValue = heldQty * price;
  if (value > limits.maxOrderValue) blocks.push(`Montant ${round2(value)} > montant max par ordre (${limits.maxOrderValue})`);
  let cashAfter, posAfter, investedAfter;
  if (order.side === 'achat') {
    cashAfter = portfolio.cash - value - fees;
    if (cashAfter < 0) blocks.push(`Fonds insuffisants : besoin ${round2(value + fees)}, disponible ${portfolio.cash}`);
    else if (cashAfter < limits.minCashReserve) blocks.push(`La réserve minimale de liquidités (${limits.minCashReserve}) ne serait plus respectée`);
    posAfter = heldValue + order.qty * price;
    investedAfter = (portfolio.invested ?? 0) + order.qty * price;
    const valueAfter = V - fees;
    if (posAfter / valueAfter * 100 > limits.maxPositionPct) blocks.push(`Ligne ${order.symbol} à ${round2(posAfter / valueAfter * 100)} % > limite ${limits.maxPositionPct} %`);
    if (investedAfter / valueAfter * 100 > limits.maxInvestedPct) blocks.push(`Exposition totale ${round2(investedAfter / valueAfter * 100)} % > limite ${limits.maxInvestedPct} %`);
  } else if (order.side === 'vente') {
    if (order.qty > heldQty) blocks.push(`Position insuffisante (${heldQty} détenus) : vente à découvert interdite`);
    cashAfter = portfolio.cash + value - fees;
    posAfter = Math.max(0, heldQty - order.qty) * price;
    investedAfter = (portfolio.invested ?? 0) - order.qty * price;
  } else blocks.push('Sens d\'ordre invalide');
  if (order.type === 'limite' && order.side === 'achat' && order.limitPrice > price * 1.05) warnings.push('Prix limite > 5 % au-dessus du cours : vérifiez');
  const valueAfter = V - fees;
  return { ok: blocks.length === 0, blocks, warnings, apres: { liquidites: round2(cashAfter), ligne: round2(posAfter), lignePct: round2(posAfter / valueAfter * 100), investiPct: round2(investedAfter / valueAfter * 100), montant: round2(value), fraisEstimes: fees } };
}

export function portfolioRisk(portfolio, limits) {
  const V = portfolio.value;
  if (V == null) return { disponible: false, raison: 'Cours manquants : ' + portfolio.missingPrices.join(', ') };
  const w = portfolio.positions.map((p) => ({ symbol: p.symbol, pct: round2(p.value / V * 100) })).sort((a, b) => b.pct - a.pct);
  const investedPct = round2((portfolio.invested / V) * 100);
  const hhi = round2(w.reduce((s, x) => s + (x.pct / 100) ** 2, 0) * 10000);
  const depassements = [
    ...w.filter((x) => x.pct > limits.maxPositionPct).map((x) => `${x.symbol} : ${x.pct} % > limite par ligne ${limits.maxPositionPct} %`),
    ...(investedPct > limits.maxInvestedPct ? [`Exposition ${investedPct} % > ${limits.maxInvestedPct} %`] : []),
    ...(portfolio.cash < limits.minCashReserve ? [`Liquidités ${portfolio.cash} < réserve ${limits.minCashReserve}`] : []),
  ];
  return { disponible: true, investiPct: investedPct, liquiditesPct: round2(100 - investedPct), plusGrosseLigne: w[0] ?? null, hhi, poids: w, depassements, limites: limits };
}

export function runPortfolioRisk(ctx) {
  const r = portfolioRisk(ctx.portfolio, ctx.limits);
  return skillResult({ id: 'risk', nom: 'Risque du portefeuille', statut: r.disponible ? 'fonctionnel' : 'indisponible', now: ctx.now, asOf: ctx.market.lastDay(), resultat: r, raison: r.raison ?? null,
    sources: [{ nom: 'Portefeuille Vigie (registre interne)', type: 'interne' }, { nom: 'Limites configurées par l\'utilisateur', type: 'interne' }],
    limites: ['Ne mesure pas la corrélation entre lignes', 'Concentration par HHI (0–10 000) : indicatif'] });
}
