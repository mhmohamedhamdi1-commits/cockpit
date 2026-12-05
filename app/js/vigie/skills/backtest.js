// 10. Time Machine — backtest. Signal à la clôture J (données ≤ J), exécution à l'ouverture J+1,
// frais et glissement inclus, calibration et test sur des périodes disjointes, comparaison à un indice de référence.
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { closes, sma, maxDrawdown } from './indicators.js';
import { simFee, feeLabel } from '../fees.js';
import { round2 } from '../util.js';

export const STRATEGIES = {
  sma_cross: { nom: 'Croisement de moyennes mobiles', grid: [[10, 50], [20, 50], [20, 100], [50, 200]], describe: ([f, s]) => `Investi si MM${f} > MM${s}`,
    signals: (bars, [f, s]) => { const cs = closes(bars), a = sma(cs, f), b = sma(cs, s); return cs.map((_, i) => (a[i] != null && b[i] != null && a[i] > b[i])); } },
  trend: { nom: 'Suivi de tendance (cours > MM et MM croissante)', grid: [[50], [100], [150]], describe: ([n]) => `Investi si clôture > MM${n} et MM${n} en hausse sur 10 séances`,
    signals: (bars, [n]) => { const cs = closes(bars), m = sma(cs, n); return cs.map((c, i) => m[i] != null && m[i - 10] != null && c > m[i] && m[i] > m[i - 10]); } },
  buy_hold: { nom: 'Achat-conservation', grid: [[]], describe: () => 'Investi en permanence', signals: (bars) => bars.map(() => true) },
};

/** Simule une stratégie sur des barres données (tout le capital, quantités entières). */
export function simulate(bars, signals, { capital = 10000, slippageBps = 5, fee = simFee } = {}) {
  let cash = capital, qty = 0, trades = 0, fees = 0, slip = 0, inMarket = 0;
  const equity = [];
  for (let i = 0; i < bars.length; i++) {
    const want = i > 0 ? signals[i - 1] : false; // décision prise la veille, exécutée à l'ouverture
    const o = bars[i].o;
    if (want && qty === 0) {
      const px = o * (1 + slippageBps / 1e4);
      let q = Math.floor(cash / px); while (q > 0 && q * px + fee(q * px) > cash) q--;
      if (q > 0) { const f = fee(q * px); cash -= q * px + f; fees += f; slip += q * (px - o); qty = q; trades++; }
    } else if (!want && qty > 0) {
      const px = o * (1 - slippageBps / 1e4); const f = fee(qty * px);
      cash += qty * px - f; fees += f; slip += qty * (o - px); qty = 0; trades++;
    }
    if (qty > 0) inMarket++;
    equity.push({ day: bars[i].day, value: cash + qty * bars[i].c });
  }
  const end = equity.at(-1)?.value ?? capital;
  const years = bars.length / 252;
  return { rendementNetPct: round2((end / capital - 1) * 100), rendementAnnuelPct: years > 0 ? round2(((end / capital) ** (1 / years) - 1) * 100) : null,
    perteMaxPct: round2(maxDrawdown(equity.map((e) => e.value)) * 100), transactions: trades, fraisTotal: round2(fees), glissementTotal: round2(slip),
    expositionPct: round2(inMarket / Math.max(1, bars.length) * 100), valeurFinale: round2(end), courbe: equity.filter((_, i) => i % 5 === 0 || i === equity.length - 1) };
}

export function backtest(market, { symbol, strategy = 'sma_cross', from = null, to = null, splitPct = 60, capital = 10000, slippageBps = 5 } = {}) {
  const def = STRATEGIES[strategy];
  if (!def) throw new Error('Stratégie inconnue');
  const all = market.history(symbol, { to: to ?? market.lastDay(), from });
  const bench = market.benchmark();
  if (all.length < 300) return { erreur: `Historique insuffisant (${all.length} séances, 300 requises)` };
  const cut = Math.floor(all.length * splitPct / 100);
  const calib = all.slice(0, cut), test = all.slice(cut);
  // Calibration : chaque paramètre est évalué UNIQUEMENT sur la période de calibration.
  const scored = def.grid.map((p) => ({ params: p, res: simulate(calib, def.signals(calib, p), { capital, slippageBps }) }))
    .sort((a, b) => b.res.rendementNetPct - a.res.rendementNetPct);
  const best = scored[0].params;
  // Test : signaux calculés avec l'historique complet jusqu'à chaque jour (échauffement des moyennes), mais simulés seulement sur la période de test.
  const sigAll = def.signals(all, best);
  const testRes = simulate(test, sigAll.slice(cut), { capital, slippageBps });
  const benchBars = market.history(bench, { from: test[0].day, to: test.at(-1).day });
  const benchRes = benchBars.length ? simulate(benchBars, benchBars.map(() => true), { capital, slippageBps: 0, fee: () => 0 }) : null;
  const assetBH = simulate(test, test.map(() => true), { capital, slippageBps });
  return {
    symbol, strategie: def.nom, regle: def.describe(best), parametresRetenus: best,
    calibration: { du: calib[0].day, au: calib.at(-1).day, seances: calib.length, essais: scored.map((s) => ({ parametres: s.params, rendementNetPct: s.res.rendementNetPct })) },
    test: { du: test[0].day, au: test.at(-1).day, seances: test.length, ...testRes },
    reference: benchRes ? { nom: market.instrument(bench)?.name ?? bench, ...benchRes, note: 'Indice sans frais ni glissement (référence théorique)' } : null,
    achatConservationActif: { ...assetBH, courbe: undefined },
    hypotheses: [`Capital initial ${capital}`, 'Tout le capital investi quand le signal est actif, sinon liquidités non rémunérées', 'Signal à la clôture J, exécution à l\'ouverture J+1', `Frais estimés : ${feeLabel()}`, `Glissement : ${slippageBps} points de base par exécution`, 'Quantités entières, pas de dividendes ni fiscalité'],
    biais: [market.meta.kind === 'demo' ? 'Données FICTIVES : aucun enseignement sur les marchés réels' : 'Biais du survivant possible (univers choisi aujourd\'hui)', 'Calendrier sans jours fériés', 'Risque de sur-optimisation limité mais non éliminé par la séparation calibration/test', 'Liquidité supposée suffisante à l\'ouverture'],
  };
}

export function runBacktest(ctx, args) {
  const { market, now } = ctx;
  const r = backtest(market, args);
  return skillResult({ id: 'backtest', nom: 'Time Machine — backtest', statut: r.erreur ? 'indisponible' : dataStatus(market), asOf: market.lastDay(), now, resultat: r, raison: r.erreur ?? null,
    sources: sourcesOf(market), limites: ['Les performances passées, simulées ou non, ne préjugent pas des performances futures'] });
}
