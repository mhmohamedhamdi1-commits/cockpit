// Gestion locative (pur) : échéances, statuts, soldes, relances, révisions, régularisation. node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { echeance, echeancesDuMois, solde, impayes, relanceLevel, revisionDue, applyRevision, endLease, regularisation, extrasOf, leaseStatus } from '../app/js/immo-rent.js';
import { rentCell, loyerAt } from '../app/js/core.js';

const P = { taux: 0.1, notifNum: (k, d) => (k === 'loyer_jour' ? 5 : d) };
const TEN = { id: 't1', lot: '01. Studio', nom: 'Sara', loyer: 2000, charges: 150, entree: '2026-01-01', sortie: '', caution: 4000, lignes: [{ libelle: 'Ménage', montant: 25 }, { libelle: 'vide', montant: 0 }], projetId: 'p1' };
const tx = (date, montant, role, extra = {}) => ({ id: Math.random().toString(36), date, periode: date.slice(0, 7), activite: 'Immobilier', sens: role === 'depense' ? 'Dépense' : 'Revenu', role: role === 'depense' ? 'eau_elec' : role, categorie: role, montant, devise: 'MAD', lot: '01. Studio', tiers: 'Sara', projetId: 'p1', ...extra });
const ten = TEN;
const ctxOf = (txs, today = '2026-11-12', tenants = [TEN]) => ({ data: { tx: txs, tenants }, today, P, lots: [{ nom: '01. Studio' }] });

test('échéance : loyer + charges + lignes supplémentaires ; statuts payé, partiel, en retard, en attente, à venir', () => {
  const ten = { ...TEN, meta: { chargesFixes: true } };
  const c = ctxOf([tx('2026-10-03', 2000, 'loyer'), tx('2026-10-03', 175, 'charges_refact'), tx('2026-09-05', 1000, 'loyer')]);
  const oct = echeance(c, ten, '2026-10');
  assert.equal(oct.du, 2175); assert.equal(oct.paye, 2175); assert.equal(oct.statut, 'paye'); assert.equal(oct.doc, 'quittance');
  assert.deepEqual(extrasOf(ten).map((l) => l.libelle), ['Ménage']);
  const sep = echeance(c, ten, '2026-09');
  assert.equal(sep.statut, 'partiel'); assert.equal(sep.reste, 1175); assert.equal(sep.doc, 'recu');
  assert.equal(echeance(c, ten, '2026-08').statut, 'retard');
  assert.equal(echeance(c, ten, '2026-11').statut, 'retard', 'le 12 > jour limite 5');
  assert.equal(echeance(ctxOf([], '2026-11-03'), ten, '2026-11').statut, 'attente');
  assert.equal(echeance(c, ten, '2026-12').statut, 'avenir');
  assert.equal(echeance(c, { ...ten, jourPaiement: 15 }, '2026-11').statut, 'attente', 'jour de paiement propre au bail');
});

test('prorata : entrée en cours de mois (calcul existant de rentCell, arrondi à 50 MAD)', () => {
  const t2 = { ...ten, entree: '2026-11-16' };
  const e = echeance(ctxOf([], '2026-11-20', [t2]), t2, '2026-11');
  assert.equal(e.loyerDu, 1000);   // 15 jours / 30 × 2000 = 1000
});

test('perdu, solde du locataire, impayés et niveaux de relance', () => {
  const t3 = { ...ten, entree: '2026-08-01', meta: { chargesFixes: true, pertes: { '2026-08': true } } };
  const c = ctxOf([tx('2026-09-02', 2175, 'loyer'), tx('2026-10-02', 2175, 'loyer')], '2026-11-20', [t3]);
  assert.equal(echeance(c, t3, '2026-08').statut, 'perdu');
  // sept et oct : 2175 reçus (couvrent loyer + charges) ; nov : rien → solde = −2175 (août perdu, exclu)
  assert.equal(solde(c, t3), -2175);
  const imp = impayes(c, t3);
  assert.ok(imp.some((e) => e.month === '2026-11' && e.statut === 'retard'));
  assert.ok(!imp.some((e) => e.month === '2026-08'), 'les échéances perdues ne sont plus relancées');
  assert.equal(relanceLevel(3), 1); assert.equal(relanceLevel(20), 2); assert.equal(relanceLevel(45), 3);
});

test('charges variables (par défaut) : affichées mais ne bloquent pas le statut du loyer', () => {
  const c = ctxOf([tx('2026-10-03', 2000, 'loyer'), tx('2026-10-03', 149, 'charges_refact')]);
  const oct = echeance(c, ten, '2026-10');
  assert.equal(oct.chargesFixes, false); assert.equal(oct.du, 2000); assert.equal(oct.statut, 'paye'); assert.equal(oct.chargesDu, 175); assert.equal(oct.chargesPaye, 149);
  assert.equal(echeance(c, ten, '2026-11').reste, 2000);
});

test('solde exact : un mois payé, un mois impayé', () => {
  const t4 = { ...ten, charges: 0, lignes: [], entree: '2026-10-01' };
  const c = ctxOf([tx('2026-10-02', 2000, 'loyer')], '2026-11-20', [t4]);
  assert.equal(solde(c, t4), -2000);
});

test('révision : historique conservé, loyer appliqué à partir de la date d\'effet, échéance prévue', () => {
  const t5 = { ...ten, entree: '2023-01-01', revision: { taux: 8, mois: 36 } };
  const due = revisionDue(t5, '2026-01-05');
  assert.equal(due.date, '2026-01-01'); assert.equal(due.due, true);
  const { avant, apres, ten: t6 } = applyRevision(t5, { taux: 8, date: '2026-02-01' });
  assert.equal(avant, 2000); assert.equal(apres, 2160);
  assert.equal(loyerAt(t6, '2026-01'), 2000, 'avant la date d\'effet : ancien loyer');
  assert.equal(loyerAt(t6, '2026-02'), 2160);
  const c = ctxOf([tx('2026-01-03', 2000, 'loyer')], '2026-03-20', [t6]);
  assert.equal(rentCell(c, '01. Studio', '2026-01').status, 'paid', 'le passé reste payé après une révision');
  assert.equal(revisionDue(t6, '2026-03-01').date, '2029-02-01');
});

test('fin de bail : statut, caution à rendre moins retenue ; états de la location', () => {
  const r = endLease(ten, { date: '2026-11-30', retenue: 500 });
  assert.equal(r.ten.sortie, '2026-11-30'); assert.equal(r.ten.statut, 'terminee'); assert.equal(r.caution, 3500);
  assert.equal(leaseStatus(r.ten, '2026-12-05'), 'terminee'); assert.equal(leaseStatus(ten, '2026-12-05'), 'active');
  assert.equal(leaseStatus({ ...ten, statut: 'archivee' }, '2026-12-05'), 'archivee');
});

test('régularisation des charges : dépenses récupérables réparties au prorata de l\'occupation, comparées aux provisions', () => {
  const tB = { ...ten, id: 't2', lot: '02. T2', nom: 'Omar', entree: '2026-04-01' };
  const c = ctxOf([
    tx('2026-02-10', 1200, 'depense', { categorieCode: 'immo.dep.eau', lot: '' }), tx('2026-05-10', 1200, 'depense', { categorieCode: 'immo.dep.eau', lot: '' }),
    tx('2026-03-01', 150, 'charges_refact'), tx('2026-04-01', 150, 'charges_refact', { lot: '02. T2', tiers: 'Omar' }),
  ], '2026-12-01', [ten, tB]);
  const r = regularisation(c, { tenants: [ten, tB], from: '2026-01', to: '2026-06', codes: ['immo.dep.eau'] });
  assert.equal(r.total, 2400);
  const sara = r.lignes.find((l) => l.ten.id === 't1'), omar = r.lignes.find((l) => l.ten.id === 't2');
  assert.equal(sara.mois, 6); assert.equal(omar.mois, 3);
  assert.equal(sara.quotePart, 1600); assert.equal(omar.quotePart, 800);
  assert.equal(sara.solde, 1450); assert.equal(omar.solde, 650);
});

test('échéances du mois : locations archivées exclues', () => {
  const c = ctxOf([], '2026-11-12', [ten, { ...ten, id: 'x', statut: 'archivee' }]);
  assert.equal(echeancesDuMois(c, c.data.tenants, '2026-11').length, 1);
});
