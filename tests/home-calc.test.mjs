import test from 'node:test';
import assert from 'node:assert/strict';
import { sumTx, averages, paceForecast, breakdown, opsOf, lastMonths, periodChoices, monthlySeries } from '../app/js/home-calc.js';
import { buildIndex, budgetStatus, computeAlerts } from '../app/js/core.js';

const T = (date, sens, categorie, montantEur, nature = 'Courant', activite = 'Perso') => ({ date, sens, categorie, montantEur, nature, activite });
const tx = [
  T('2026-09-05', 'Revenu', 'Salaire', 3000), T('2026-09-10', 'Dépense', 'Loyer', 1000), T('2026-09-12', 'Dépense', 'Courses', 200),
  T('2026-10-05', 'Revenu', 'Salaire', 3000), T('2026-10-06', 'Revenu', 'Prime', 600), T('2026-10-10', 'Dépense', 'Loyer', 1000), T('2026-10-20', 'Dépense', 'Restaurant', 100),
  T('2026-10-21', 'Dépense', 'Bourse', 500, 'Investissement'),
  T('2026-11-05', 'Revenu', 'Salaire', 3000), T('2026-11-06', 'Dépense', 'Courses', 150),
];
const grp = (t) => ({ Loyer: 'Logement', Courses: 'Alimentation', Restaurant: 'Alimentation' }[t.categorie] || 'Autres');

test('sumTx : résultat, investi hors résultat, taux d’épargne', () => {
  const s = sumTx(tx.filter((t) => t.date.startsWith('2026-10')));
  assert.equal(s.rev, 3600); assert.equal(s.dep, 1100); assert.equal(s.inv, 500); assert.equal(s.res, 2500);
  assert.ok(Math.abs(s.rate - 2500 / 3600) < 1e-9);
  assert.equal(sumTx([T('2026-10-22', 'Revenu', 'Vente', 200, 'Investissement')]).inv, -200);   // désinvesti
  assert.equal(sumTx([]).rate, null);
});
test('averages : 12 derniers mois complets, mois en cours exclu, mois avant la 1re opération ignorés', () => {
  const a = averages(tx, '2026-11-15');
  assert.equal(a.months, 2); assert.equal(a.from, '2026-09'); assert.equal(a.to, '2026-10');
  assert.equal(a.rev, (3000 + 3600) / 2); assert.equal(a.dep, (1200 + 1100) / 2);
  assert.ok(Math.abs(a.tauxEpargne - (6600 - 2300) / 6600) < 1e-9);
  assert.ok(Math.abs(a.tauxInvest - 500 / 6600) < 1e-9);
  assert.equal(a.partial, false);
});
test('averages : un seul mois de données → mois en cours (partiel) ; aucune donnée → zéros', () => {
  const only = tx.filter((t) => t.date.startsWith('2026-11'));
  const a = averages(only, '2026-11-15'); assert.equal(a.partial, true); assert.equal(a.months, 1); assert.equal(a.rev, 3000);
  const z = averages([], '2026-11-15'); assert.equal(z.months, 0); assert.equal(z.tauxEpargne, null);
});
test('paceForecast : projection fiable à partir du 5', () => {
  assert.equal(paceForecast(300, '2026-11-03').projected, null);
  const p = paceForecast(300, '2026-11-10'); assert.equal(p.days, 30); assert.equal(p.projected, 900); assert.equal(p.perDay, 30);
});
test('breakdown : dépenses par groupe puis catégories, parts', () => {
  const b = breakdown(tx.filter((t) => t.date.startsWith('2026-10')), 'dep', grp);
  assert.deepEqual(b.map((x) => [x.label, x.value]), [['Logement', 1000], ['Alimentation', 100]]);
  assert.ok(Math.abs(b[0].share - 1000 / 1100) < 1e-9); assert.deepEqual(b[1].cats, [{ label: 'Restaurant', value: 100 }]);
  assert.deepEqual(breakdown(tx.filter((t) => t.date.startsWith('2026-10')), 'rev').map((x) => x.label), ['Salaire', 'Prime']);
  assert.deepEqual(breakdown(tx, 'inv').map((x) => [x.label, x.value]), [['Bourse', 500]]);
});
test('opsOf : filtre par groupe et catégorie', () => {
  assert.equal(opsOf(tx, 'dep', { group: 'Alimentation', groupOf: grp }).length, 3);
  assert.equal(opsOf(tx, 'dep', { cat: 'Courses' }).length, 2);
  assert.equal(opsOf(tx, 'rev', { group: 'Prime' }).length, 1);
});
test('monthlySeries / lastMonths / periodChoices', () => {
  assert.deepEqual(lastMonths('2026-02', 3), ['2025-12', '2026-01', '2026-02']);
  const s = monthlySeries(tx, ['2026-09', '2026-10', '2026-12']);
  assert.deepEqual(s.map((x) => x.res), [1800, 2500, 0]);
  const p = periodChoices('2026-11-30', '2025-03');
  assert.deepEqual(p.map((x) => x.id), ['cur', 'prev', '3m', 'ytd', 'y-1', 'all']);
  assert.deepEqual([p[0].from, p[1].from, p[2].from, p[2].to, p[4].to, p[5].from], ['2026-11', '2026-10', '2026-09', '2026-11', '2025-12', '2025-03']);
});

// ---- budget du mois (core.js, partagé avec les notifications serveur)
const ctx = (budget, extra = []) => {
  const data = { params: budget == null ? [] : [{ cle: 'budget_mensuel', valeur: String(budget) }], categories: [], lots: [], tx: [...tx, ...extra], invoices: [], tenants: [], snapshots: [], import_lignes: [], rappels: [], recurring: [], accounts: [], projets: [] };
  return { data, today: '2026-11-20', ...buildIndex(data), immoView: 'mine' };
};
test('budgetStatus : aucun budget → null ; niveaux ok / warn / over', () => {
  assert.equal(budgetStatus(ctx(null)), null);
  assert.equal(budgetStatus(ctx(1000)).level, 'ok');          // 150 / 1000
  assert.equal(budgetStatus(ctx(180)).level, 'warn');         // 150 / 180 = 83 %
  const o = budgetStatus(ctx(100)); assert.equal(o.level, 'over'); assert.equal(o.reste, -50);
  assert.equal(budgetStatus(ctx(200, [T('2026-11-10', 'Dépense', 'Immo', 999, 'Courant', 'Immobilier')])).dep, 150);   // seul le Perso compte
  assert.equal(budgetStatus(ctx(200, [T('2026-11-10', 'Dépense', 'Actions', 999, 'Investissement')])).dep, 150);         // l’investi n’est pas une dépense
});
test('alerte budget : id par mois et niveau (une notification par niveau)', () => {
  const warn = computeAlerts(ctx(180)).find((a) => a.id.startsWith('budget:'));
  assert.equal(warn.id, 'budget:2026-11:warn'); assert.equal(warn.kind, 'warn');
  const over = computeAlerts(ctx(100)).find((a) => a.id.startsWith('budget:'));
  assert.equal(over.id, 'budget:2026-11:over'); assert.equal(over.kind, 'bad'); assert.match(over.title, /dépassé/);
  assert.equal(computeAlerts(ctx(1000)).some((a) => a.id.startsWith('budget:')), false);
});
