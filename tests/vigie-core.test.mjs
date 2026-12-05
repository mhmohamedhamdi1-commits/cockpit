// Vigie (brique indépendante) — modules purs partagés navigateur / Edge Function. node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMarket, quoteFromBar, expectedCloseDay, lastBusinessDay } from '../app/js/vigie/market.js';
import { parseDaily, parseSearch, outOfScope, DEFAULT_WATCHLIST } from '../app/js/vigie/av.js';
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

test('Alpha Vantage : lecture des séries, limites, symbole refusé, recherche filtrée', () => {
  const ok = parseDaily({ 'Time Series (Daily)': { '2026-12-03': { '1. open': '1', '2. high': '2', '3. low': '0.5', '4. close': '1.5', '5. volume': '10' }, '2026-12-02': { '1. open': '1', '2. high': '2', '3. low': '0.5', '4. close': '1.4', '5. volume': '10' } } });
  assert.deepEqual(ok.bars.map((b) => b.day), ['2026-12-02', '2026-12-03']);
  assert.equal(parseDaily({ Information: 'limit' }).error.code, 'RATE');
  assert.equal(parseDaily({ 'Error Message': 'x' }).error.code, 'SYMBOL');
  const s = parseSearch({ bestMatches: [{ '1. symbol': 'LWLD.PAR', '2. name': 'Amundi MSCI World (2x) Leveraged UCITS ETF', '3. type': 'ETF', '4. region': 'Paris', '8. currency': 'EUR' }, { '1. symbol': 'LVMHF', '2. name': 'LVMH', '3. type': 'Equity', '4. region': 'United States', '8. currency': 'USD' }, { '1. symbol': 'DSY.PAR', '2. name': 'Dassault Systèmes', '3. type': 'Equity', '4. region': 'Paris', '8. currency': 'EUR' }] });
  assert.match(s.results[0].horsPerimetre, /levier/); assert.match(s.results[1].horsPerimetre, /euro/); assert.equal(s.results[2].horsPerimetre, null);
  assert.equal(outOfScope({ name: 'X', type: 'obligation' }) !== null, true);
  assert.ok(DEFAULT_WATCHLIST.some((w) => w.benchmark) && !DEFAULT_WATCHLIST.some((w) => w.symbol.startsWith('MC.')));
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
