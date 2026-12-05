// 12. Synthèse de décision : « acheter », « vendre » ou « ne rien faire », avec arguments pour/contre,
// risques, coûts estimés et ce qui ferait changer la conclusion. Règles déterministes ; le texte
// explicatif est généré par gabarit (aucun modèle de langage ne décide ni ne touche aux ordres).
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { runScanner } from './scanner.js';
import { analyzeChart } from './chart.js';
import { timingPlan } from './timing.js';
import { upcomingFor } from './calendar.js';
import { interpret } from './news.js';
import { sizePosition } from './sizing.js';
import { checkOrder } from './portfolio-risk.js';
import { addDays, round2 } from '../util.js';
import { simFee } from '../fees.js';

export function decide(ctx, symbol, { scan = null } = {}) {
  const { market, portfolio, limits } = ctx;
  const inst = market.instrument(symbol);
  const bars = market.history(symbol, { to: market.lastDay() });
  const quote = market.quote(symbol);
  const held = portfolio.positions.find((p) => p.symbol === symbol);
  const scanRow = (scan ?? runScanner(ctx).resultat).lignes.find((l) => l.symbol === symbol);
  const pour = [], contre = [], risques = [], changerait = [];
  let conclusion = 'ne rien faire', order = null, sizing = null, risk = null, venteInfo = null;
  const closed = portfolio.closedPositions?.find((p) => p.symbol === symbol);
  if (bars.length < 80 || !quote.price) {
    contre.push('Données insuffisantes ou cours indisponible');
    return { symbol, conclusion, pour, contre, risques, changerait: ['Disposer d\'un historique et d\'un cours à jour'], couts: null, ordre: null };
  }
  const chart = analyzeChart(bars); delete chart.serie; delete chart.mm;
  const plan = timingPlan(bars, { held: !!held });
  const events = upcomingFor(market, symbol, 3);
  const news = market.news({ from: addDays(market.lastDay(), -14), symbols: [symbol] }).map((n) => ({ titre: n.title, ...interpret(n) }));
  const tone = news.filter((n) => !n.suspect).reduce((s, n) => s + n.score, 0);
  if (news.some((n) => n.suspect)) risques.push('Une actualité au contenu suspect a été ignorée (traitée comme donnée, pas comme instruction)');
  if (events.length) risques.push(`Événement proche : ${events.map((e) => `${e.title} le ${e.day}`).join(' ; ')}`);
  if (chart.indicateurs.atr14Pct > 3) risques.push(`Volatilité journalière élevée (ATR ${chart.indicateurs.atr14Pct} % du cours)`);
  if (quote.freshness === 'cloture' || quote.freshness === 'differe') risques.push(`Cours non temps réel : ${quote.label}`);

  if (held) {
    if (plan.sens === 'vente' && plan.declencheurAtteint) {
      conclusion = 'vendre';
      pour.push(plan.declencheur.replace('Sortie si', 'Condition de sortie remplie :'));
      contre.push('Vendre cristallise le résultat ; un rebond reste possible');
      order = { symbol, isin: inst.isin, side: 'vente', qty: held.qty, type: 'limite', limitPrice: round2(quote.price * 0.995), tif: 'jour' };
      changerait.push(`Clôture revenant au-dessus de ${plan.niveauSortie}`, 'Contexte de marché redevenant haussier');
    } else {
      // Règles de vente partielle (déterministes) : dépassement de la limite par ligne, prise de bénéfices.
      const V = portfolio.value;
      const gainPct = held.costBasis ? (held.qty * quote.price - held.costBasis) / held.costBasis * 100 : 0;
      const excess = V ? Math.ceil((held.qty * quote.price - V * limits.maxPositionPct / 100) / quote.price) : 0;
      if (excess > 0) {
        conclusion = 'vendre';
        pour.push(`Rééquilibrage : la ligne pèse ${round2(held.qty * quote.price / V * 100)} % du portefeuille, au-delà de votre limite de ${limits.maxPositionPct} %`);
        contre.push('La tendance de fond n\'est pas cassée : seule la partie excédentaire est concernée');
        order = { symbol, isin: inst.isin, side: 'vente', qty: Math.min(held.qty, excess), type: 'limite', limitPrice: round2(quote.price * 0.995), tif: 'jour' };
        changerait.push('Relever la limite par ligne dans les Réglages', 'Baisse du cours ramenant la ligne sous la limite');
      } else if (gainPct >= 15 && chart.indicateurs.rsi14 > 70 && held.qty >= 2) {
        conclusion = 'vendre';
        pour.push(`Prise de bénéfices partielle : +${round2(gainPct)} % sur votre prix de revient et RSI14 à ${chart.indicateurs.rsi14} (sur-achat)`);
        contre.push('La tendance peut se prolonger : on ne vend que la moitié');
        order = { symbol, isin: inst.isin, side: 'vente', qty: Math.floor(held.qty / 2), type: 'limite', limitPrice: round2(quote.price * 0.995), tif: 'jour' };
        changerait.push('RSI14 revenant sous 70', 'Gain latent repassant sous +15 %');
      } else {
        pour.push(`Position conservée : ${plan.declencheur.toLowerCase()} non atteint`);
        changerait.push(plan.declencheur);
      }
    }
    if (order?.side === 'vente') {
      const proceeds = order.qty * order.limitPrice;
      const cost = held.costBasis / held.qty * order.qty;
      venteInfo = { prixRevientUnitaire: round2(held.costBasis / held.qty), resultatEstime: round2(proceeds - cost - simFee(proceeds)), quantiteDetenue: held.qty, quantiteRestante: held.qty - order.qty };
      pour.push(`Résultat estimé de la vente : ${venteInfo.resultatEstime} (frais estimés déduits, avant impôt)`);
    }
  } else if (!scanRow?.retenu) {
    contre.push(...(scanRow?.raisons ?? ['Hors univers scanné']).map((r) => 'Filtre du scanner : ' + r));
    changerait.push('L\'actif repasse les filtres de liquidité, volatilité et qualité de données');
  } else if (plan.sens === 'achat') {
    pour.push(`Contexte : ${plan.regime}`);
    if (closed) pour.push(`Rachat possible : vous avez déjà détenu cette valeur (résultat réalisé ${closed.realized})`);
    if (plan.declencheurAtteint) pour.push('Condition d\'entrée remplie : ' + plan.declencheur); else contre.push('Condition d\'entrée non remplie : ' + plan.declencheur);
    if (tone > 0) pour.push('Actualités récentes plutôt favorables (interprétation automatique)'); if (tone < 0) contre.push('Actualités récentes plutôt défavorables (interprétation automatique)');
    if (chart.indicateurs.rsi14 > 70) contre.push(`RSI14 élevé (${chart.indicateurs.rsi14})`);
    if (events.length) contre.push('Publication imminente : risque d\'écart de cours, entrée différée');
    sizing = sizePosition({ portfolio, symbol, price: plan.zone.haut, invalidation: plan.invalidation, limits });
    if (!sizing.qty) contre.push(`Quantité calculée nulle (${sizing.contrainte})`);
    if (plan.declencheurAtteint && !events.length && sizing.qty > 0) {
      order = { symbol, isin: inst.isin, side: 'achat', qty: sizing.qty, type: 'limite', limitPrice: plan.zone.haut, tif: 'jour' };
      risk = checkOrder({ order, portfolio, limits, price: quote.price, instrument: inst, ordersToday: ctx.ordersToday ?? 0 });
      if (risk.ok) conclusion = 'acheter'; else { contre.push(...risk.blocks.map((b) => 'Bloqué par le contrôle de risque : ' + b)); order = null; }
    }
    risques.push(`Scénario d'invalidation : clôture sous ${plan.invalidation} (perte estimée ${sizing?.risqueEnDevise ?? 'n/d'} si atteinte, hors glissement)`);
    changerait.push(conclusion === 'acheter' ? `Clôture sous ${plan.invalidation} avant l'exécution` : plan.declencheur, ...(events.length ? [`Passage de l'événement du ${events[0].day}`] : []));
  } else {
    contre.push(plan.declencheur);
    changerait.push('Passage du contexte en « tendance haussière » ou rebond confirmé sur support en stagnation');
  }
  const couts = order ? { montant: round2(order.qty * order.limitPrice), fraisEstimes: checkOrder({ order, portfolio, limits, price: quote.price }).apres?.fraisEstimes ?? null, glissementEstime: round2(order.qty * quote.price * 0.0005) } : null;
  const achatInfo = order?.side === 'achat' ? { zone: plan.zone, prixLimite: order.limitPrice, invalidation: plan.invalidation, objectif: plan.objectif ?? null, horizonSeances: plan.horizonSeances,
    risqueEnDevise: sizing?.risqueEnDevise ?? null, rachat: !!closed } : null;
  return { symbol, nom: inst.name, isin: inst.isin, achatInfo, venteInfo, conclusion, pour, contre, risques, changerait, couts, ordre: order, dimensionnement: sizing, controleRisque: risk, timing: plan, cours: quote, graphique: chart, evenements: events };
}

/** Texte de synthèse par gabarit (déterministe). */
export function explain(d) {
  const verb = { acheter: 'Proposition d\'ACHAT', vendre: 'Proposition de VENTE', 'ne rien faire': 'Aucune action proposée' }[d.conclusion];
  return [`${verb} — ${d.nom ?? d.symbol}.`, d.pour.length ? `Pour : ${d.pour.join(' ; ')}.` : '', d.contre.length ? `Contre : ${d.contre.join(' ; ')}.` : '',
    d.changerait.length ? `Ce qui changerait la conclusion : ${d.changerait.join(' ; ')}.` : ''].filter(Boolean).join(' ');
}

export function runDecision(ctx, symbol) {
  const d = decide(ctx, symbol);
  return skillResult({ id: 'decision', nom: 'Synthèse de décision', statut: dataStatus(ctx.market), asOf: ctx.market.lastDay(), now: ctx.now, resultat: { ...d, synthese: explain(d) },
    sources: [...sourcesOf(ctx.market), { nom: 'Portefeuille et limites Vigie', type: 'interne' }],
    limites: ['Règles simples et transparentes, non optimisées pour la performance', 'Une proposition n\'est jamais un ordre : elle doit être approuvée individuellement', 'Aucun rendement n\'est garanti'] });
}
