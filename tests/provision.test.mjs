// Cashflow estimé (Provision) et cashflow cible : le calculé ignore le futur, la provision l'inclut, la cible dit « au seuil / il manque », l'alerte prévient avant la chute.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TABLES, fromDb } from '../app/js/schema.js';
import * as core from '../app/js/core.js';
import { buildMockDb } from './mockdata.mjs';

// Mois de novembre 2026 : cashflow au 04/12 = 5000 − 1000 = 4000 (octobre) + 3000 − 800 = 6200 ; aujourd'hui = 2026-12-04
function mk({ cible, extra = [], today = '2026-12-04' } = {}) {
  const d = buildMockDb({ withBackup: false });
  const base = d.tx.find((x) => x.activite === 'Perso');
  const tx = (date, sens, categorie, m, activite = 'Perso') => ({ ...base, categorie_code: null, id: crypto.randomUUID(), date, periode: date.slice(0, 7), activite, sens, nature: 'Courant', categorie, montant: m, montant_eur: m, devise: 'EUR', taux: 1, projet_id: null });
  d.tx = [tx('2026-10-05', 'Revenu', 'Salaire & primes', 5000), tx('2026-10-08', 'Dépense', 'Courses', 1000), tx('2026-11-05', 'Revenu', 'Salaire & primes', 3000), tx('2026-11-10', 'Dépense', 'Courses', 800), ...extra.map((e) => tx(...e))];
  d.accounts = []; d.snapshots = []; d.rappels = []; d.recurring = [];
  if (cible != null) d.params = [...d.params.filter((p) => p.cle !== 'cashflow_cible'), { ...d.params[0], cle: 'cashflow_cible', valeur: String(cible) }];
  const data = {};
  for (const t of TABLES) data[t.key] = (d[t.key] || []).filter((r) => !r.deleted_at).map((r) => fromDb(t, r));
  return { data, today, immoView: 'mine', ...core.buildIndex(data) };
}

test('le cashflow ignore le futur ; la provision l\'inclut (revenus et dépenses à venir)', () => {
  const c = mk({ extra: [['2026-12-10', 'Dépense', 'Loyer', 900], ['2026-12-15', 'Revenu', 'Salaire & primes', 3000], ['2027-01-05', 'Dépense', 'Impôts', 400], ['2026-12-12', 'Dépense', 'La bourse', 500]] });
  assert.equal(core.cashflowCalc(c).value, 6200, 'le calculé ne compte pas les opérations datées après aujourd\'hui');
  const p = core.cashflowProvision(c);
  assert.equal(p.status, 'ok'); assert.equal(p.base, 6200);
  assert.equal(p.n, 4); assert.equal(p.value, 6200 - 900 + 3000 - 500 - 400); assert.equal(p.net, p.value - p.base);
  assert.deepEqual(p.steps.map((s) => s.date), ['2026-12-10', '2026-12-12', '2026-12-15', '2027-01-05']);
  assert.deepEqual(p.steps.map((s) => s.solde), [5300, 4800, 7800, 7400]);
  assert.equal(p.end, '2027-01-05');
  // sans opération future : la provision = le calculé
  const none = core.cashflowProvision(mk());
  assert.equal(none.n, 0); assert.equal(none.value, 6200); assert.equal(none.level, 'ok');
  // l'entreprise n'entre jamais dans la provision
  assert.equal(core.cashflowProvision(mk({ extra: [['2026-12-20', 'Dépense', 'Autre', 9999, 'Entreprise']] })).n, 0);
});

test('cashflow cible : seuil atteint, ou combien il manque pour remplir les poches', () => {
  assert.equal(core.cashflowCalc(mk()).target.set, false, 'pas de cible : rien à comparer');
  const ok = core.cashflowCalc(mk({ cible: 5000 })).target;
  assert.equal(ok.set, true); assert.equal(ok.reached, true); assert.equal(ok.gap, 1200); assert.equal(ok.manque, 0);
  const low = core.cashflowCalc(mk({ cible: 8000 })).target;
  assert.equal(low.reached, false); assert.equal(low.manque, 1800); assert.ok(Math.abs(low.ratio - 6200 / 8000) < 1e-9);
});

test('provision : niveaux ok / warn (sous la cible) / danger (sous zéro), point bas, marge et besoin', () => {
  const ok = core.cashflowProvision(mk({ cible: 3000, extra: [['2026-12-10', 'Dépense', 'Loyer', 900], ['2026-12-20', 'Dépense', 'Voyages', 1500]] }));
  assert.equal(ok.level, 'ok'); assert.equal(ok.low.solde, 3800); assert.equal(ok.marge, 800); assert.equal(ok.besoin, 0);
  const warn = core.cashflowProvision(mk({ cible: 4000, extra: [['2026-12-10', 'Dépense', 'Loyer', 900], ['2026-12-20', 'Dépense', 'Voyages', 1500]] }));
  assert.equal(warn.level, 'warn'); assert.equal(warn.firstBelow.date, '2026-12-20'); assert.equal(warn.low.date, '2026-12-20'); assert.equal(warn.besoin, 200); assert.equal(warn.marge, -200);
  const danger = core.cashflowProvision(mk({ cible: 1000, extra: [['2026-12-10', 'Dépense', 'Loyer', 900], ['2026-12-20', 'Dépense', 'Voyages', 6000], ['2026-12-28', 'Revenu', 'Salaire & primes', 3000]] }));
  assert.equal(danger.level, 'danger'); assert.equal(danger.firstNeg.date, '2026-12-20'); assert.equal(danger.low.solde, -700); assert.equal(danger.besoinZero, 700); assert.equal(danger.besoin, 1700);
  assert.equal(danger.value, 2300, 'la rentrée du 28 remonte le solde final, mais le point bas reste le 20');
  // sans cible : seul le passage sous zéro compte
  assert.equal(core.cashflowProvision(mk({ extra: [['2026-12-10', 'Dépense', 'Loyer', 900]] })).level, 'ok');
});

test('alerte : seulement si une opération à venir fait chuter le cashflow (jamais pour un solde déjà bas sans nouvelle sortie)', () => {
  const alerts = (c) => core.computeAlerts(c).filter((a) => a.id.startsWith('projection:'));
  assert.equal(alerts(mk({ cible: 4000, extra: [['2026-12-10', 'Dépense', 'Loyer', 900]] })).length, 0, 'reste au-dessus de la cible');
  const w = alerts(mk({ cible: 4000, extra: [['2026-12-20', 'Dépense', 'Voyages', 2400]] }));
  assert.equal(w.length, 1); assert.equal(w[0].kind, 'warn'); assert.equal(w[0].id, 'projection:2026-12-20:warn'); assert.equal(w[0].detail, 'prov');
  const d = alerts(mk({ cible: 4000, extra: [['2026-12-20', 'Dépense', 'Voyages', 7000]] }));
  assert.equal(d[0].kind, 'bad'); assert.equal(d[0].id, 'projection:2026-12-20:danger'); assert.match(d[0].title, /passera à/);
  // déjà sous la cible aujourd'hui, et seulement des rentrées à venir : pas d'alerte
  assert.equal(alerts(mk({ cible: 9000, extra: [['2026-12-20', 'Revenu', 'Salaire & primes', 500]] })).length, 0);
});

test('simulation « et si » : une opération hypothétique (ou modifiée) change la provision sans toucher aux données', () => {
  const c = mk({ cible: 4000 });
  const hyp = { id: '__sim', date: '2026-12-18', activite: 'Perso', sens: 'Dépense', categorie: 'Voyages', montantEur: 3000 };
  const after = core.cashflowProvision(c, { extra: [hyp] });
  assert.equal(after.level, 'warn'); assert.equal(after.low.solde, 3200);
  assert.equal(core.cashflowProvision(c).level, 'ok'); assert.equal(c.data.tx.length, 4);
  // modifier une opération existante = l'ignorer puis ajouter la nouvelle version
  const ex = mk({ cible: 4000, extra: [['2026-12-18', 'Dépense', 'Voyages', 3000]] });
  const id = ex.data.tx.find((t) => t.date === '2026-12-18').id;
  assert.equal(core.cashflowProvision(ex).level, 'warn');
  assert.equal(core.cashflowProvision(ex, { skipId: id }).level, 'ok');
});

test('budget du mois : seulement les vraies dépenses (celles datées après aujourd\'hui ne comptent pas)', () => {
  const c = mk({ extra: [['2026-12-02', 'Dépense', 'Courses', 100], ['2026-12-20', 'Dépense', 'Voyages', 900]] });
  c.P.budget = 1000;
  assert.equal(core.budgetStatus(c).dep, 100);
  assert.equal(core.budgetStatus(c).level, 'ok');
});
