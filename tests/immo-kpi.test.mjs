import test from 'node:test';
import assert from 'node:assert/strict';
import { flows, ratios, monthly, levelRend, levelOcc, levelLtv, levelDscr } from '../app/js/immo-kpi.js';

const T = (date, sens, categorie, montant, nature = 'Courant', projetId = 'p1') => ({ date, activite: 'Immobilier', sens, categorie, montant, nature, projetId });
const mad = (t) => t.montant;
const tx = [
  T('2024-01-10', 'Dépense', 'Acquisition', 1000000, 'Investissement'), T('2024-02-01', 'Dépense', 'Travaux', 200000, 'Investissement'), T('2024-03-01', 'Revenu', 'Remboursement travaux', 20000, 'Investissement'),
  T('2024-01-05', 'Revenu', 'Apport en capital', 600000, 'Financement'), T('2024-01-06', 'Revenu', 'Prêt reçu', 600000, 'Financement'),
  T('2025-11-05', 'Revenu', 'Loyer', 10000), T('2026-01-05', 'Revenu', 'Loyer', 10000), T('2026-02-05', 'Revenu', 'Loyer', 10000), T('2026-03-05', 'Revenu', 'Charges refacturées', 1000),
  T('2026-02-10', 'Dépense', 'Syndic', 2000), T('2026-04-10', 'Dépense', 'Entretien', 1000),
  T('2026-04-15', 'Dépense', 'Remboursement prêt', 5000, 'Financement'), T('2026-05-15', 'Dépense', 'Remboursement prêt', 5000, 'Financement'),
  T('2026-06-01', 'Dépense', 'Distribution aux associés', 30000, 'Financement'),
  T('2024-06-05', 'Revenu', 'Loyer', 999999),   // hors des 12 derniers mois
];
const cur = '2026-06';

test('flows : coût investi net, apports, retraits, dette, 12 mois glissants', () => {
  const f = flows(tx, { mad, cur });
  assert.equal(f.cout, 1180000); assert.equal(f.apports, 600000); assert.equal(f.retraits, 30000); assert.equal(f.dette, 590000);
  assert.equal(f.loyers12, 30000); assert.equal(f.refact12, 1000); assert.equal(f.revC12, 31000); assert.equal(f.charges12, 3000); assert.equal(f.net12, 28000);
  assert.equal(f.remb12, 10000); assert.equal(f.cash12, 18000);
});
test('flows : « ma part » pondère chaque opération', () => {
  const f = flows(tx, { mad, cur, w: () => 0.5 });
  assert.equal(f.cout, 590000); assert.equal(f.loyers12, 15000); assert.equal(f.cash12, 9000);
});
test('ratios : rendement, ROI sur apports, cash-on-cash, retour sur capital, endettement', () => {
  const f = flows(tx, { mad, cur });
  const r = ratios(f, { valeur: 1500000, estimee: true });
  assert.ok(Math.abs(r.rendBrut - 30000 / 1180000) < 1e-12); assert.ok(Math.abs(r.rendNet - 28000 / 1180000) < 1e-12);
  assert.equal(r.plusValue, 320000);
  const equity = 1500000 - 590000 + f.treso;
  assert.equal(r.equity, equity); assert.equal(r.gainFP, equity + 30000 - 600000);
  assert.ok(Math.abs(r.roiFP - (equity + 30000 - 600000) / 600000) < 1e-12);
  assert.ok(Math.abs(r.cashOnCash - 18000 / 600000) < 1e-12);
  assert.ok(Math.abs(r.ltv - 590000 / 1500000) < 1e-12); assert.equal(r.dscr, 2.8); assert.ok(Math.abs(r.chargeRatio - 3000 / 31000) < 1e-12);
  const remaining = Math.max(0, 600000 - 30000 - Math.max(0, f.treso));
  assert.equal(r.remaining, remaining);
  assert.equal(r.paybackYears, remaining <= 0 ? 0 : remaining / 18000);
});
test('ratios : sans apport ni coût → null (pas de division par zéro) ; valeur non estimée → pas de plus-value', () => {
  const r = ratios(flows([], { mad, cur }), { valeur: 0 });
  assert.equal(r.rendBrut, null); assert.equal(r.roiFP, null); assert.equal(r.cashOnCash, null); assert.equal(r.paybackYears, null); assert.equal(r.ltv, null); assert.equal(r.dscr, null);
  assert.equal(ratios(flows(tx, { mad, cur }), { valeur: 1180000, estimee: false }).plusValue, null);
});
test('retour sur capital : capital déjà récupéré → 0 an ; cash-flow négatif → inconnu', () => {
  const rich = [T('2026-01-01', 'Revenu', 'Apport en capital', 100, 'Financement'), T('2026-02-01', 'Dépense', 'Distribution aux associés', 100, 'Financement')];
  assert.equal(ratios(flows(rich, { mad, cur }), {}).paybackYears, 0);
  const poor = [T('2026-01-01', 'Revenu', 'Apport en capital', 1000, 'Financement'), T('2026-01-02', 'Dépense', 'Syndic', 1000)];
  assert.equal(ratios(flows(poor, { mad, cur }), {}).paybackYears, null);
});
test('monthly : loyers, charges, remboursements et cash-flow par mois', () => {
  const m = monthly(tx, { mad }, ['2026-02', '2026-04', '2026-05']);
  assert.deepEqual(m.map((x) => [x.loyers, x.charges, x.remb, x.cash]), [[10000, 2000, 0, 8000], [0, 1000, 5000, -6000], [0, 0, 5000, -5000]]);
});
test('niveaux des indicateurs', () => {
  assert.equal(levelRend(0.07), 'good'); assert.equal(levelRend(0.04), 'flat'); assert.equal(levelRend(0.01), 'bad'); assert.equal(levelRend(null), 'flat');
  assert.equal(levelOcc(0.95), 'good'); assert.equal(levelOcc(0.5), 'bad'); assert.equal(levelLtv(0.4), 'good'); assert.equal(levelLtv(0.9), 'bad');
  assert.equal(levelDscr(1.5), 'good'); assert.equal(levelDscr(0.8), 'bad');
});
