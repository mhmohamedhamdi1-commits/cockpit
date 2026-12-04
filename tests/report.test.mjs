// Reporting façon Excel (app/js/report.js) : colonnes, lignes de la feuille perso, CashFlow identique à core.cashflowSeries,
// soldes de fin de période, reporting immobilier (signes, part, trésorerie, occupation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columns, reportPerso, reportImmo } from '../app/js/report.js';
import { cashflowSeries } from '../app/js/core.js';
import { defaultRole } from '../app/js/roles.js';

const GROUPS = { Loyer: 'Logement', Courses: 'Alimentation', Restaurant: 'Alimentation', Voyages: 'Voyages', Meubles: 'Exceptionnel', Téléphone: 'Équipement', Mobile: 'Télécoms & abonnements', 'La bourse': 'Investissements', Immobilier: 'Investissements', Impôts: 'Impôts & frais admin', Divers: 'Autres', Inconnue: 'Groupe inconnu' };
// le rôle de chaque catégorie est celui qu'elle reçoit à la création (voir roles.js) ; le Reporting ne regarde que le rôle
const T = (date, sens, categorie, montantEur, extra = {}) => ({ date, activite: 'Perso', sens, categorie, montantEur, nature: 'Courant', role: defaultRole('Perso', sens, categorie, GROUPS[categorie] || ''), ...extra });
const tx = [
  T('2025-11-27', 'Revenu', 'Salaire & primes', 4000), T('2025-12-05', 'Dépense', 'Loyer', 1100),
  T('2026-01-27', 'Revenu', 'Salaire & primes', 4700), T('2026-01-10', 'Dépense', 'Loyer', 1150), T('2026-01-12', 'Dépense', 'Courses', 300), T('2026-01-15', 'Dépense', 'Restaurant', 80),
  T('2026-02-27', 'Revenu', 'Salaire & primes', 4700), T('2026-02-14', 'Revenu', 'Revenu boursier', 120), T('2026-02-20', 'Revenu', 'Distribution Résidence Test', 1000, { nature: 'Financement' }),
  T('2026-02-10', 'Dépense', 'Loyer', 1150), T('2026-02-11', 'Dépense', 'Voyages', 900), T('2026-02-12', 'Dépense', 'Meubles', 400), T('2026-02-13', 'Dépense', 'Téléphone', 600),
  T('2026-02-15', 'Dépense', 'La bourse', 2000, { nature: 'Investissement' }), T('2026-02-16', 'Dépense', 'Impôts', 500), T('2026-02-17', 'Dépense', 'Mobile', 20), T('2026-02-18', 'Dépense', 'Inconnue', 7),
  T('2026-03-27', 'Revenu', 'Football', 60), T('2026-03-28', 'Revenu', 'Remboursement', 15),
  { date: '2026-02-01', activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyer', montantEur: 999, nature: 'Courant' },   // ignoré dans le perso
];
const ctx = { tx, groupOf: (t) => GROUPS[t.categorie] || 'Autres', today: '2026-03-31', year: 2026, patrimoineAt: (d) => (d < '2026-02-01' ? 10000 : 12000) };
const row = (rep, id) => rep.rows.find((r) => r.id === id);

test('colonnes : année précédente, 12 mois, année, année suivante ; mois en cours et futurs repérés', () => {
  const c = columns(2026, '2026-03-15');
  assert.equal(c.length, 15);
  assert.deepEqual([c[0].label, c[1].label, c[3].label, c[12].label, c[13].label, c[14].label], ['2025', 'janv.-26', 'mars-26', 'déc.-26', '2026', '2027']);
  assert.ok(c[3].current && !c[4].current && c[4].future && c[14].future && !c[13].future);
});

test('perso : lignes de la feuille (revenus, dépense courante / exceptionnelle, résultat, projets, impôts) et totaux', () => {
  const r = reportPerso(ctx);
  const v = (id, k) => row(r, id).values[k];
  assert.equal(v('rev:Revenu entreprise', '2026-01'), 4700);
  assert.equal(v('rev:Revenu immobilier', '2026-02'), 1000, 'distribution d’un projet → revenu immobilier');
  assert.equal(v('rev:Revenu boursier', '2026-02'), 120);
  assert.equal(v('rev:Revenu Football', '2026-03'), 60);
  assert.equal(v('rev:Autres', '2026-03'), 15, 'catégories non prévues → Autres');
  assert.equal(v('revenu', 'Y2026'), 4700 * 2 + 120 + 1000 + 60 + 15);
  assert.equal(v('revenu', 'Y2025'), 4000);
  assert.equal(v('dc:Logement', '2026-02'), 1150);
  assert.equal(v('dc:Alimentation', '2026-01'), 380);
  assert.equal(v('dc:Groupe inconnu', '2026-02'), 7, 'un groupe quelconque forme sa propre ligne');
  assert.equal(v('de:Voyages', '2026-02'), 900);
  assert.equal(v('de:Exceptionnel', '2026-02'), 400);
  assert.equal(v('de:Équipement', '2026-02'), 600);
  assert.equal(v('depc', '2026-02'), 1150 + 20 + 7);
  assert.equal(v('depe', '2026-02'), 1900);
  assert.equal(v('dept', '2026-02'), 1177 + 1900);
  assert.equal(v('res', '2026-02'), 5820 - 3077);
  assert.equal(v('inv:La bourse', '2026-02'), 2000);
  assert.equal(v('inv', 'Y2026'), 2000);
  assert.equal(v('imp', '2026-02'), 500);
  assert.ok(Math.abs(v('ep', '2026-02') - (5820 - 3077) / 5820) < 1e-9);
  assert.equal(v('revenu', '2026-02') - 999 < 6000, true, 'l’immobilier n’entre pas dans le perso');
  assert.ok(row(r, 'dc:Alimentation').expandable && row(r, 'dc:Alimentation/Courses').parent === 'dc:Alimentation');
});

test('perso : CashFlow = formule de la feuille (identique à cashflowSeries) ; un ajustement de trésorerie est une vraie opération', () => {
  const r = reportPerso(ctx);
  const ser = cashflowSeries(tx.filter((t) => t.activite === 'Perso'));
  for (const m of ['2026-01', '2026-02', '2026-03']) assert.ok(Math.abs(row(r, 'cf').values[m] - ser.find((x) => x.month === m).cashflow) < 1e-6, m);
  assert.equal(row(r, 'cf').values.Y2025, ser.find((x) => x.month === '2025-12').cashflow, 'année précédente = solde de fin décembre');
  assert.equal(row(r, 'cf').values.Y2026, row(r, 'cf').values['2026-03'], 'année en cours = dernier mois');
  assert.equal(row(r, 'cf').values['2026-04'], null, 'mois futur vide');
  const a = reportPerso({ ...ctx, tx: [...tx, T('2026-02-10', 'Revenu', 'Ajustement de trésorerie', 100)] });
  assert.equal(row(a, 'cf').values['2026-01'], row(r, 'cf').values['2026-01']);
  assert.equal(row(a, 'cf').values['2026-02'], row(r, 'cf').values['2026-02'] + 100);
  assert.equal(row(r, 'pat').values['2026-01'], 10000); assert.equal(row(r, 'pat').values['2026-03'], 12000);
});

test('immobilier : revenus / exploitation / résultat, investissement et financement signés, trésorerie, part et occupation', () => {
  const I = (date, sens, categorie, montant, nature = 'Courant') => ({ date, activite: 'Immobilier', sens, categorie, montant, devise: 'MAD', montantEur: montant * 0.09, nature, projetId: 'p1' });
  const itx = [I('2025-12-01', 'Revenu', 'Apport en capital', 100000, 'Financement'), I('2026-01-05', 'Revenu', 'Loyer', 2000), I('2026-01-06', 'Revenu', 'Charges refacturées', 100), I('2026-01-07', 'Dépense', 'Eau & électricité', 300),
    I('2026-01-08', 'Dépense', 'Travaux', 5000, 'Investissement'), I('2026-01-09', 'Revenu', 'Remboursement travaux', 200, 'Investissement'), I('2026-01-10', 'Dépense', 'Distribution aux associés', 1000, 'Financement')];
  const r = reportImmo({ tx: itx, today: '2026-01-31', year: 2026, toMad: (t) => t.montant, part: () => 0.5, occupancyAt: () => 0.75 });
  const v = (id, k) => row(r, id).values[k];
  assert.equal(r.devise, 'MAD');
  assert.equal(v('revenu', '2026-01'), 1050); assert.equal(v('dep', '2026-01'), 150); assert.equal(v('res', '2026-01'), 900);
  assert.equal(v('inv', '2026-01'), (5000 - 200) * 0.5, 'investissement net = dépenses − remboursements');
  assert.equal(v('fin', '2026-01'), -500); assert.equal(v('fin', 'Y2025'), 50000);
  assert.equal(v('treso', 'Y2025'), 50000);
  assert.equal(v('treso', '2026-01'), (100000 + 2000 + 100 - 300 - 5000 + 200 - 1000) * 0.5);
  assert.equal(v('occ', '2026-01'), 0.75); assert.equal(v('occ', '2026-02'), null);
  assert.equal(row(r, 'rev:Loyer').values.Y2026, 1000);
  assert.ok(r.rows.findIndex((x) => x.id === 'rev:Loyer') < r.rows.findIndex((x) => x.id === 'rev:Charges refacturées'), 'catégories triées par montant');
  assert.ok(!r.rows.some((x) => x.parent === undefined && x.cls === 'k-detail' && Object.values(x.values).every((y) => !y)), 'aucune ligne de détail vide');
});

test('perso : les lignes dépendent du RÔLE, pas du libellé (renommer « Loyer », « La bourse », « Impôts » ne change rien)', () => {
  const rename = { Loyer: 'Logement mensuel', 'La bourse': 'Mes placements', 'Impôts': 'Fisc', 'Salaire & primes': 'Paie', Voyages: 'Vacances' };
  const tx2 = tx.map((t) => (rename[t.categorie] ? { ...t, categorie: rename[t.categorie] } : t));   // même rôle, nouveau libellé
  const a = reportPerso(ctx), b = reportPerso({ ...ctx, tx: tx2, groupOf: (t) => GROUPS[Object.keys(rename).find((k) => rename[k] === t.categorie) || t.categorie] || 'Autres' });
  for (const id of ['revenu', 'depc', 'depe', 'dept', 'res', 'inv', 'imp', 'cf']) assert.deepEqual(b.rows.find((r) => r.id === id).values, a.rows.find((r) => r.id === id).values, id);
  assert.equal(b.rows.find((r) => r.id === 'rev:Revenu entreprise').values['2026-01'], 4700, 'le revenu du travail reste rattaché à sa ligne');
  assert.ok(b.rows.some((r) => r.id === 'inv:Mes placements'), 'la ligne d’investissement porte le nouveau libellé');
});
