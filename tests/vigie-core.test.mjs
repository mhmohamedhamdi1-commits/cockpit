// Vigie (brique indépendante) — modules purs partagés navigateur / Edge Function. node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMarket, quoteFromBar, expectedCloseDay, lastBusinessDay } from '../app/js/vigie/market.js';
import { normQuote, parseRating, chartToBars, screenerBody, fxTable, freshnessLabel, DEFAULT_SCAN, regionOf, localThresholds } from '../app/js/vigie/yahoo.js';
import { DETECTORS, series, historicalEdge, marketRegime, snapshotScore, analyzeBuy, analyzeExit, sizeEUR, withLive } from '../app/js/vigie/skills/opportunities.js';
import { computePortfolio, valuationSeries, periodPerformance } from '../app/js/vigie/ledger.js';
import { DEFAULT_LIMITS } from '../app/js/vigie/config.js';
import { businessDays } from '../app/js/vigie/util.js';
import * as core from '../app/js/vigie/orders-core.js';
import { classifyRegime } from '../app/js/vigie/skills/regime.js';
import { sizePosition } from '../app/js/vigie/skills/sizing.js';
import { checkOrder } from '../app/js/vigie/skills/portfolio-risk.js';
import { simulate } from '../app/js/vigie/skills/backtest.js';
import { scenarios } from '../app/js/vigie/skills/scenarios.js';
import { replay } from '../app/js/vigie/skills/replay.js';
import { decide } from '../app/js/vigie/skills/decision.js';
import { sma, rsi } from '../app/js/vigie/skills/indicators.js';

const T0 = Date.parse('2026-12-04T10:00:00Z');   // vendredi 11 h à Paris → clôture attendue : jeudi 03/12
const L = { ...DEFAULT_LIMITS };

/** Marché synthétique : 120 séances jusqu'au 03/12/2026, tendance douce + oscillation. */
function synth({ until = '2026-12-03', drift = 0.12, base = {} } = {}) {
  const syms = ['AAA.PAR', 'BBB.PAR', 'ETF.PAR'];
  const bars = {};
  for (const [k, s] of syms.entries()) {
    const days = businessDays('2026-05-01', until).slice(-120);
    bars[s] = days.map((day, i) => { const c = (base[s] ?? 60 + k * 30) + i * drift + 1.4 * Math.sin(i / 4 + k); return { day, o: c * 0.998, h: c * 1.01, l: c * 0.99, c, v: 2e6 }; });
  }
  return makeMarket({ instruments: [{ symbol: 'AAA.PAR', name: 'Alpha', type: 'action' }, { symbol: 'BBB.PAR', name: 'Bêta', type: 'action' }, { symbol: 'ETF.PAR', name: 'ETF Monde', type: 'etf', benchmark: true }], bars, now: () => T0 });
}
const pfOf = (market, { cash = 10000, fills = [] } = {}) => {
  const prices = Object.fromEntries(market.instruments().map((i) => [i.symbol, market.quote(i.symbol).price]));
  return computePortfolio({ movements: [{ type: 'depot', amount: cash, day: '2026-11-01' }], fills, prices });
};

test('marché : étiquette « clôture », jour attendu, dernier jour ouvré (Paris)', () => {
  const q = quoteFromBar('X', { day: '2026-12-03', c: 10 });
  assert.equal(q.freshness, 'cloture'); assert.match(q.label, /Clôture du 03\/12\/2026/);
  assert.equal(quoteFromBar('X', null).freshness, 'indisponible');
  assert.equal(expectedCloseDay(T0), '2026-12-03');
  assert.equal(expectedCloseDay(Date.parse('2026-12-04T18:00:00Z')), '2026-12-04');
  assert.equal(lastBusinessDay(Date.parse('2026-12-06T10:00:00Z')), '2026-12-04');   // dimanche → vendredi
});

test('KPI : un versement ou un retrait ne crée ni gain ni rendement ; gain = réalisé + latent', () => {
  const movements = [{ type: 'depot', amount: 1000, day: '2026-01-05' }, { type: 'depot', amount: 500, day: '2026-01-07' }, { type: 'retrait', amount: 300, day: '2026-01-08' }];
  const fills = [{ symbol: 'X', side: 'achat', qty: 10, price: 50, fees: 0, day: '2026-01-05' }];
  const px = { '2026-01-05': 50, '2026-01-06': 55, '2026-01-07': 55, '2026-01-08': 55 };
  const s = valuationSeries({ movements, fills, days: Object.keys(px), closeOn: (d) => ({ X: px[d] }) });
  const perf = periodPerformance(s, '2026-01-05', '2026-01-08');
  assert.equal(perf.twrPct, 5); assert.equal(perf.gain, 50);
  const pf = computePortfolio({ movements, fills, prices: { X: 55 } });
  assert.equal(pf.netContributions, 1200); assert.equal(pf.gain, 50); assert.equal(pf.gain, pf.realized + pf.unrealized);
  assert.equal(computePortfolio({ movements, fills, prices: {} }).value, null);   // cours manquant → indisponible, jamais 0
});

test('indicateurs et contexte de marché (règles explicites)', () => {
  assert.deepEqual(sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  assert.equal(rsi(Array.from({ length: 30 }, (_, i) => 10 + i), 14).at(-1), 100);
  const bars = Array.from({ length: 300 }, (_, i) => { const c = 100 * 1.003 ** i * (1 + 0.002 * Math.sin(i)); return { day: String(i), o: c, h: c * 1.005, l: c * 0.995, c, v: 1e6 }; });
  assert.equal(classifyRegime(bars).regime, 'tendance haussière');
  assert.equal(classifyRegime(bars.slice(0, 50)).regime, 'indéterminé');
});

test('dimensionnement et contrôle de risque bloquant', () => {
  const lim = { ...L, maxPositionPct: 100, maxInvestedPct: 100, maxOrderValue: 1e9, minCashReserve: 0 };
  assert.equal(sizePosition({ portfolio: { value: 10000, cash: 10000, invested: 0, positions: [] }, symbol: 'X', price: 100, invalidation: 95, limits: lim }).qty, 20);
  const r = checkOrder({ order: { symbol: 'X', side: 'achat', qty: 200, type: 'marche' }, portfolio: { value: 10000, cash: 10000, invested: 0, positions: [] }, limits: L, price: 100 });
  assert.equal(r.ok, false); assert.match(r.blocks.join(), /Fonds insuffisants|montant max/);
  const s = checkOrder({ order: { symbol: 'X', side: 'vente', qty: 5, type: 'marche' }, portfolio: { value: 10000, cash: 9800, invested: 200, positions: [{ symbol: 'X', qty: 2, value: 200 }] }, limits: L, price: 100 });
  assert.match(s.blocks.join(), /découvert/);
});

test('version figée : empreinte stable (clés triées), toute modification la change', () => {
  const a = core.canonical({ b: 1, a: { d: 2, c: 3 } }), b = core.canonical({ a: { c: 3, d: 2 }, b: 1 });
  assert.equal(a, b);
  assert.notEqual(core.canonical({ qty: 5 }), core.canonical({ qty: 6 }));
});

test('proposition : validation, version, validité jusqu\'à la fin de la séance suivante', () => {
  const mk = synth();
  const inst = mk.instrument('AAA.PAR');
  assert.throws(() => core.validateDraft(null, {}), /liste de suivi/);
  assert.throws(() => core.validateDraft(inst, { symbol: 'AAA.PAR', side: 'achat', qty: 1.5, type: 'marche' }), /entière/);
  const q = mk.quote('AAA.PAR');
  const p = core.buildPayload({ symbol: 'AAA.PAR', side: 'achat', qty: 3, type: 'limite', limitPrice: q.price }, inst, q);
  assert.equal(p.refQuoteLabel, q.label);
  assert.equal(new Date(core.expiryFor(q, T0, L)).toISOString(), '2026-12-04T16:30:00.000Z');
  assert.throws(() => core.buildPayload({ symbol: 'AAA.PAR', side: 'achat', qty: 1, type: 'marche' }, inst, { price: null }), /Cours indisponible/);
});

test('acceptation : expirée, cours périmés, variation de prix, risque, pause', () => {
  const mk = synth();
  const q = mk.quote('AAA.PAR');
  const payload = core.buildPayload({ symbol: 'AAA.PAR', side: 'achat', qty: 3, type: 'limite', limitPrice: q.price }, mk.instrument('AAA.PAR'), q);
  const order = { expires_at: T0 + 3600e3 };
  const pf = pfOf(mk);
  assert.ok(core.preflightAccept({ order, payload, market: mk, portfolio: pf, limits: L, now: T0 }).risk.ok);
  assert.throws(() => core.preflightAccept({ order: { expires_at: T0 - 1 }, payload, market: mk, portfolio: pf, limits: L, now: T0 }), (e) => e.code === 'EXPIRED');
  assert.throws(() => core.preflightAccept({ order, payload, market: mk, portfolio: pf, limits: L, now: T0, paused: true }), (e) => e.code === 'PAUSED');
  assert.throws(() => core.preflightAccept({ order, payload: { ...payload, refPrice: q.price * 0.95 }, market: mk, portfolio: pf, limits: L, now: T0 }), (e) => e.code === 'DRIFT');
  const old = synth({ until: '2026-11-27' });   // plus d'une séance de retard
  assert.throws(() => core.preflightAccept({ order, payload: { ...payload, refPrice: old.quote('AAA.PAR').price }, market: old, portfolio: pfOf(old), limits: L, now: T0 }), (e) => e.code === 'STALE');
  assert.throws(() => core.preflightAccept({ order, payload: { ...payload, qty: 1000 }, market: mk, portfolio: pf, limits: L, now: T0 }), (e) => e.code === 'RISK');
});

test('ordres acceptés en cours : liquidités et titres réservés', () => {
  const pf = { cash: 1000, positions: [{ symbol: 'X', qty: 10 }] };
  const r = core.withPending(pf, [{ id: 'a', payload: { side: 'achat', qty: 2, limitPrice: 100, symbol: 'Y' }, filled_qty: 0 }, { id: 'b', payload: { side: 'vente', qty: 4, symbol: 'X' }, filled_qty: 1 }, { id: 'me', payload: { side: 'achat', qty: 9, limitPrice: 100, symbol: 'Z' } }], 'me', () => 100);
  assert.equal(r.cash, 799.8); assert.equal(r.positions[0].qty, 7);
});

test('saisie d\'exécution : avant acceptation, quantité, date future, découvert, avertissement de prix', () => {
  const payload = { symbol: 'X', side: 'achat', qty: 5, limitPrice: 100 };
  const base = { order: { status: 'approuve', filled_qty: 0, origin: 'demande' }, payload, held: 0, today: '2026-12-04', createdDay: '2026-12-03' };
  assert.throws(() => core.validateExecution({ ...base, order: { status: 'propose' }, qty: 1, price: 100 }), /acceptez d'abord/);
  assert.throws(() => core.validateExecution({ ...base, qty: 6, price: 100 }), /1 à 5/);
  assert.throws(() => core.validateExecution({ ...base, qty: 1, price: 100, day: '2027-01-01' }), /futur/);
  assert.throws(() => core.validateExecution({ ...base, qty: 1, price: 100, day: '2026-12-01' }), /antérieure/);
  const x = core.validateExecution({ ...base, qty: 3, price: 102, fees: 1.5, day: '2026-12-04' });
  assert.equal(x.complete, false); assert.equal(x.warnings.length, 1);
  assert.throws(() => core.validateExecution({ ...base, payload: { ...payload, side: 'vente' }, held: 2, qty: 3, price: 100 }), /ne détenez que 2/);
  assert.deepEqual(core.aggregateFills([{ qty: 3, price: 100, fees: 1 }, { qty: 2, price: 105, fees: 0 }]), { filled_qty: 5, avg_fill_price: 102, fees: 1 });
});

test('saisie directe : prix aberrant à confirmer, vente supérieure à la position refusée', () => {
  const mk = synth(); const inst = mk.instrument('BBB.PAR'); const close = mk.history('BBB.PAR').at(-1);
  assert.throws(() => core.validateTrade({ inst, d: { symbol: 'BBB.PAR', side: 'achat', qty: 1, price: close.c * 2, day: '2026-12-03' }, held: 0, close, today: '2026-12-04' }), (e) => e.code === 'CHECK');
  assert.equal(core.validateTrade({ inst, d: { symbol: 'BBB.PAR', side: 'achat', qty: 1, price: close.c * 2, day: '2026-12-03' }, held: 0, close, confirm: true, today: '2026-12-04' }).qty, 1);
  assert.throws(() => core.validateTrade({ inst, d: { symbol: 'BBB.PAR', side: 'vente', qty: 1, price: close.c, day: '2026-12-03' }, held: 0, close, today: '2026-12-04' }), /ne détenez que 0/);
});

test('propositions : allègement si une ligne dépasse la limite ; propositions du jour sans doublon', () => {
  const mk = synth();
  const px = mk.quote('AAA.PAR').price;
  const qty = Math.floor(1500 / px);
  const portfolio = pfOf(mk, { cash: 2000, fills: [{ symbol: 'AAA.PAR', side: 'achat', qty, price: px, fees: 0, day: '2026-12-02' }] });
  const ctx = { market: mk, now: T0, limits: L, portfolio, ordersToday: 0 };
  const d = decide(ctx, 'AAA.PAR');
  assert.equal(d.conclusion, 'vendre'); assert.match(d.pour.join(' '), /Rééquilibrage/); assert.ok(d.venteInfo.quantiteRestante > 0);
  const daily = core.dailyProposals(ctx, { busySymbols: new Set(['AAA.PAR']) });
  assert.ok(daily.every((p) => p.draft.symbol !== 'AAA.PAR'));
  const req = core.requestedProposal(ctx, 'BBB.PAR');
  assert.equal(req.draft.side, 'achat'); assert.ok(req.draft.qty >= 1); assert.match(req.reasons.synthese, /.+/);
});

test('rejeu : aucune information postérieure à la date', () => {
  const full = synth(), cut = synth({ until: '2026-10-15' });
  const a = replay(full, { day: '2026-10-15', symbol: 'AAA.PAR', now: 0 }).observable, b = replay(cut, { day: '2026-10-15', symbol: 'AAA.PAR', now: 0 }).observable;
  // les deux marchés n'ont pas le même début de fenêtre (120 séances) : on compare ce qui dépend de la date
  assert.equal(a.graphique.dernier.day, '2026-10-15'); assert.equal(b.graphique.dernier.day, '2026-10-15');
});

test('backtest (arithmétique) et scénarios (reproductibles, frais doublés jamais meilleurs)', () => {
  const s = simulate([{ day: 'a', o: 10, c: 10 }, { day: 'b', o: 10, c: 11 }, { day: 'c', o: 11, c: 11 }], [true, false, false], { capital: 1000, slippageBps: 0, fee: () => 1 });
  assert.equal(s.valeurFinale, 1097); assert.equal(s.transactions, 2);
  const mk = synth();
  const a = scenarios(mk, { symbol: 'AAA.PAR', paths: 300 }), b = scenarios(mk, { symbol: 'AAA.PAR', paths: 300 });
  assert.deepEqual(a, b); assert.ok(a.scenarios[1].mediane <= a.scenarios[0].mediane);
});

test('comparaison avec le relevé : écarts détectés, champs vides ignorés', () => {
  const e = core.reconcileDiffs({ cash: 100, positions: [{ symbol: 'X', qty: 3 }] }, { cash: '150', positions: { X: '3', Y: '2', Z: '' } });
  assert.deepEqual(e.map((x) => `${x.type}:${x.symbol ?? ''}:${x.ecart}`), ['liquidités::50', 'position:Y:2']);
});

// ---------------- Marché en direct (Yahoo) et moteur d'opportunités ----------------
test('cotations Yahoo : normalisation, pence → livres, note des analystes, étiquette de fraîcheur', () => {
  const q = normQuote({ symbol: 'AAPL', longName: 'Apple Inc.', currency: 'USD', regularMarketPrice: 200, regularMarketChangePercent: 1.5, quoteSourceName: 'Nasdaq Real Time Price', exchangeDataDelayedBy: 15, marketState: 'REGULAR', regularMarketTime: 1796000000, averageAnalystRating: '1.8 - Buy', fiftyDayAverage: 190, twoHundredDayAverage: 180, earningsTimestamp: 1797000000 });
  assert.equal(q.realtime, true); assert.equal(q.rating.libelle, 'Achat'); assert.equal(q.earningsTs, 1797000000000);
  assert.match(freshnessLabel(q), /Temps réel \(Nasdaq Real Time Price\)/);
  const l = normQuote({ symbol: 'ULVR.L', currency: 'GBp', regularMarketPrice: 4500, quoteSourceName: 'Delayed Quote', exchangeDataDelayedBy: 15, marketState: 'REGULAR' });
  assert.equal(l.currency, 'GBP'); assert.equal(l.price, 45); assert.match(freshnessLabel(l), /Différé de 15 min/);
  assert.match(freshnessLabel({ ...q, marketState: 'CLOSED' }), /Marché fermé/);
  assert.equal(parseRating('3.6 - Underperform').note, 3.6); assert.equal(parseRating(null), null);
});

test('historiques et paramètres du balayage : barres sans valeurs nulles, requête multi-régions, taux de change', () => {
  const r = chartToBars({ chart: { result: [{ meta: { currency: 'USD', gmtoffset: -18000 }, timestamp: [1764945000, 1765031400, 1765117800], indicators: { quote: [{ open: [1, 2, null], high: [1, 2, null], low: [1, 2, null], close: [1, 2, null], volume: [10, 20, null] }] } }] } });
  assert.equal(r.bars.length, 2);
  const b = screenerBody({ ...DEFAULT_SCAN, regions: ['fr', 'de'] }, { offset: 250 });
  assert.equal(b.offset, 250); assert.equal(b.query.operands[0].operator, 'or'); assert.equal(b.query.operands[1].operands[1], 2e9);
  const fx = fxTable([{ symbol: 'EURUSD=X', price: 1.25 }, { symbol: 'EURGBP=X', price: 0.8 }]);
  assert.equal(fx.USD, 0.8); assert.equal(fx.GBP, 1.25); assert.equal(fx.EUR, 1);
});

/** Série synthétique : 400 séances de tendance haussière régulière, puis un scénario final paramétrable. */
function trendBars({ n = 400, end = 'flat', vol = 1e6 } = {}) {
  const bars = []; let c = 50;
  for (let i = 0; i < n; i++) {
    c = c * (1 + 0.0015) * (1 + 0.004 * Math.sin(i / 3));
    bars.push({ day: new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10), o: c * 0.998, h: c * 1.006, l: c * 0.994, c, v: vol });
  }
  if (end === 'breakout') { const p = bars.at(-1); const hi = Math.max(...bars.slice(-252).map((b) => b.h)); bars.push({ day: '2026-12-04', o: p.c, h: hi * 1.03, l: p.c * 0.999, c: hi * 1.025, v: vol * 3 }); }
  if (end === 'dip') { for (let k = 0; k < 3; k++) { const p = bars.at(-1); bars.push({ day: `2026-12-0${k + 2}`, o: p.c, h: p.c, l: p.c * 0.96, c: p.c * 0.965, v: vol }); } }
  if (end === 'crash') { for (let k = 0; k < 12; k++) { const p = bars.at(-1); bars.push({ day: `2026-12-${String(k + 10).padStart(2, '0')}`, o: p.c, h: p.c, l: p.c * 0.95, c: p.c * 0.955, v: vol }); } }
  return bars;
}
const qOf = (bars, extra = {}) => { const b = bars.at(-1); return { symbol: 'TST', name: 'Test SA', exchange: 'NYSE', region: 'us', currency: 'USD', price: b.c, open: b.o, high: b.h, low: b.l, volume: b.v, changePct: 1, marketState: 'CLOSED', realtime: true, ...extra }; };

test('détecteurs : tendance + cassure du plus haut 52 semaines avec volume ; repli RSI(2) en tendance', () => {
  const up = trendBars({ end: 'breakout' }); const S = series(up); const i = S.n - 1;
  assert.ok(DETECTORS.tendance.test(S, i), 'tendance'); assert.ok(DETECTORS.cassure52.test(S, i, { frac: 1 }), 'cassure');
  const dip = trendBars({ end: 'dip' }); const D = series(dip);
  assert.ok(DETECTORS.repli.test(D, D.n - 1), 'repli RSI(2)');
  assert.equal(DETECTORS.cassure52.test(D, D.n - 1, { frac: 1 }), null);
  const e = historicalEdge(S, 'tendance'); assert.ok(e.n >= 1 && e.horizon === 40);
});

test('opportunité d\'achat : score, plan (stop sous le cours, objectifs 2R/3R), explication sourcée, taille en euros', () => {
  const bars = trendBars({ end: 'breakout' });
  const o = analyzeBuy({ q: qOf(bars), bars, regime: { state: 'favorable', reasons: ['S&P 500 au-dessus de sa MM200'], exposure: 1, ret12_1: 0.1 }, today: '2026-12-04', limits: L, capital: 10000, cash: 10000, fx: 0.9, minScore: 40 });
  assert.ok(o && o.side === 'achat' && o.score >= 40, JSON.stringify(o?.score));
  assert.ok(o.niveaux.stop < o.niveaux.entree && o.niveaux.objectif1 > o.niveaux.entree && o.niveaux.objectif2 > o.niveaux.objectif1);
  assert.ok(o.signaux.every((s) => s.explication && s.reference));
  assert.ok(o.taille.qty >= 1 && o.taille.risk <= 10000 * 0.01 + 1);
  assert.match(o.synthese, /Achat proposé — Test SA/);
  const late = analyzeBuy({ q: qOf(bars, { earningsTs: Date.now() + 2 * 86400e3 }), bars, regime: null, today: '2026-12-04', limits: L, capital: 10000, minScore: 0 });
  assert.ok(late.risques.some((r) => /Résultats attendus/.test(r)) && late.score < o.score + 5, 'malus résultats imminents');
  assert.equal(analyzeBuy({ q: qOf(bars), bars: bars.slice(0, 100), regime: null, today: '2026-12-04', limits: L, capital: 10000 }), null, 'historique insuffisant');
});

test('vente : stop suiveur touché → tout vendre ; prise de bénéfices partielle ; position saine → rien', () => {
  const crash = trendBars({ end: 'crash' });
  const ex = analyzeExit({ q: qOf(crash), bars: crash, regime: null, today: '2026-12-22', position: { qty: 10, avgCostCcy: crash.at(-30).c }, limits: L, capital: 10000 });
  assert.equal(ex.kind, 'vendre'); assert.equal(ex.qty, 10); assert.match(ex.pour.join(), /Stop|Tendance cassée/);
  const up = trendBars();
  assert.equal(analyzeExit({ q: qOf(up), bars: up, regime: null, today: '2026-12-04', position: { qty: 10, avgCostCcy: up.at(-5).c }, limits: L, capital: 10000 }), null);
  const conc = analyzeExit({ q: qOf(up), bars: up, regime: null, today: '2026-12-04', position: { qty: 100, avgCostCcy: up.at(-5).c, valueEUR: 5000 }, limits: L, capital: 10000 });
  assert.equal(conc.kind, 'alleger'); assert.ok(conc.qty >= 1 && conc.qty < 100);
});

test('contexte de marché et présélection : règles explicites', () => {
  const up = trendBars();
  assert.equal(marketRegime({ idxBars: up, idxQuote: { price: up.at(-1).c }, vix: { price: 14 } }).state, 'favorable');
  const crash = trendBars({ end: 'crash' });
  const r = marketRegime({ idxBars: crash, idxQuote: { price: crash.at(-1).c * 0.8 }, vix: { price: 32 } });
  assert.equal(r.state, 'défavorable'); assert.ok(r.exposure < 0.5);
  const s = snapshotScore({ price: 105, ma50: 100, ma200: 90, high52: 106, changePct: 3, volume: 3e6, avgVol3m: 1e6, region: 'us' }, { chg52Rank: 0.9, now: Date.parse('2026-12-04T21:30:00Z') });
  assert.ok(s.score >= 55 && s.flags.includes('tendance') && s.flags.includes('volume anormal'), JSON.stringify(s));
  assert.equal(snapshotScore({ price: 10 }).score, 0);
  assert.equal(withLive([{ day: '2026-12-03', c: 1 }], { price: 2, open: 1.5, high: 2.1, low: 1.4, volume: 9 }, '2026-12-04').at(-1).c, 2);
});

test('taille en euros : risque fixe / distance au stop, plafonnée (ligne, montant, liquidités), réduite en marché défavorable', () => {
  const lim = { ...L, maxPositionPct: 100, maxOrderValue: 1e9, minCashReserve: 0 };
  assert.equal(sizeEUR({ capital: 10000, cash: null, entry: 100, stop: 95, fx: 1, limits: lim }).qty, 20);
  assert.equal(sizeEUR({ capital: 10000, cash: null, entry: 100, stop: 95, fx: 1, limits: lim, exposure: 0.5 }).qty, 10);
  assert.equal(sizeEUR({ capital: 10000, cash: 500, entry: 100, stop: 95, fx: 1, limits: lim }).qty, 5);
  assert.equal(sizeEUR({ capital: 10000, cash: null, entry: 100, stop: 95, fx: 0.5, limits: lim }).qty, 40);
});

test('validation d\'une opportunité : quantité, vente ≤ détenu, avertissement de prix ; positions multi-devises', () => {
  const base = { order: { status: 'propose' }, payload: { side: 'achat', refPrice: 100 }, held: 0, today: '2026-12-04' };
  assert.equal(core.validateValidation({ ...base, qty: 3, price: 101 }).qty, 3);
  assert.equal(core.validateValidation({ ...base, qty: 3, price: 110 }).warnings.length, 1);
  assert.throws(() => core.validateValidation({ ...base, qty: 0, price: 100 }), /Quantité/);
  assert.throws(() => core.validateValidation({ ...base, order: { status: 'refuse' }, qty: 1, price: 100 }), /statut/);
  assert.throws(() => core.validateValidation({ ...base, payload: { side: 'vente', refPrice: 100 }, held: 2, qty: 3, price: 100 }), /ne détenez que 2/);
  const fe = core.fillsEUR([{ symbol: 'AAPL', side: 'achat', qty: 10, price: 200, fees: 1, fx: 0.9, currency: 'USD', day: '2026-11-01' }, { symbol: 'AAPL', side: 'vente', qty: 4, price: 220, fees: 1, fx: 0.92, currency: 'USD', day: '2026-12-01' }]);
  assert.equal(fe[0].price, 180);
  const pos = core.positionsCcy(fe);
  assert.equal(pos.AAPL.qty, 6); assert.equal(pos.AAPL.avgCostCcy, 200); assert.equal(pos.AAPL.currency, 'USD');
  const pf = computePortfolio({ movements: [{ type: 'depot', amount: 5000, day: '2026-10-01' }], fills: fe, prices: { AAPL: 230 * 0.95 } });
  assert.equal(pf.positions[0].qty, 6);
  assert.equal(pf.realized, Math.round((4 * 220 * 0.92 - 1 - 4 * (1801 / 10)) * 100) / 100);   // résultat réalisé en euros, effet de change compris
});

test('reste du monde : région d\'après le suffixe, seuils du screener convertis en devise locale', () => {
  assert.deepEqual(['AAPL', 'MC.PA', 'BNZL.L', '8766.T', 'PMZ-UN.TO', '0700.HK', 'BHP.AX', '^GSPC'].map(regionOf), ['us', 'fr', 'gb', 'jp', 'ca', 'hk', 'au', null]);
  const fx = { GBP: 1.2, JPY: 1 / 173, HKD: 1 / 8.5 };
  assert.equal(localThresholds('jp', fx).minMarketCap, 346e9);
  assert.equal(localThresholds('gb', fx).minMarketCap, Math.round(2e9 * 100 / 1.2));   // capitalisations londoniennes en pence
  assert.equal(localThresholds('fr', fx).minMarketCap, 2e9);
});

test('proposition : indice de confiance + libellé + facteurs, explication courte (≤ 3 signaux)', () => {
  const bars = trendBars({ end: 'breakout' });
  const o = analyzeBuy({ q: qOf(bars), bars, regime: { state: 'favorable', reasons: [], exposure: 1, ret12_1: 0.1 }, today: '2026-12-04', limits: L, capital: null, minScore: 0 });
  assert.ok(['Élevée', 'Bonne', 'Moyenne', 'Faible'].includes(o.confianceLabel));
  assert.match(o.facteurs[0], /signa/); assert.ok(o.facteurs.includes('marché favorable'));
  assert.ok(o.resume.length < 160 && /^[A-ZÉ]/.test(o.resume) && o.resume.endsWith('.'), o.resume);
});
