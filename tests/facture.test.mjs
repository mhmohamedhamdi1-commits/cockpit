// Facture locataire : calcul du total, valeurs par défaut, échéance, mémoire dans la note. node --test tests/facture.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { invoiceTotal, fmtAmount, dueDate, historyLine, parseHistory, previousOf, withHistory, initialValues, buildInvoice, DEFAULTS } from '../app/js/facture.js';

test('total = loyer + eau + électricité + ménage + minuterie', () => {
  assert.equal(invoiceTotal({ loyer: 3000, eau: 40, elec: 120, menage: 25, minuterie: 5 }), 3190);
  assert.equal(invoiceTotal({ loyer: '3000', eau: '37,5', elec: '', menage: 25, minuterie: 5 }), 3067.5);
  assert.equal(invoiceTotal({ loyer: 1000, eau: -5, elec: 'abc' }), 1000);   // négatif / texte ignorés
  assert.equal(invoiceTotal({ loyer: 0.1, eau: 0.2 }), 0.3);                 // pas de dérive flottante
});

test('valeurs par défaut : loyer connu, ménage 25, minuterie 5, eau/élec à saisir', () => {
  assert.deepEqual(DEFAULTS, { menage: 25, minuterie: 5 });
  assert.deepEqual(initialValues({ loyer: 2500, note: '' }, '2026-12'), { loyer: 2500, eau: 0, elec: 0, menage: 25, minuterie: 5 });
});

test('formats', () => {
  assert.equal(fmtAmount(3190), '3 190');
  assert.equal(fmtAmount(1234567.5), '1 234 567,50');
  assert.equal(fmtAmount(0), '0');
  assert.ok(!/[  ]/.test(fmtAmount(12345)));
});

test('échéance : le 5 du mois, bornée à la fin du mois', () => {
  assert.equal(dueDate('2026-12'), '2026-12-05');
  assert.equal(dueDate('2027-02', 31), '2027-02-28');
  assert.equal(dueDate('2028-02', 31), '2028-02-29');
  assert.equal(dueDate('2026-12', 0), '2026-12-05');
});

test('historique dans la note : écriture, relecture, rappel du mois précédent', () => {
  const nov = { loyer: 3000, eau: 37.5, elec: 120, menage: 25, minuterie: 5 };
  const line = historyLine('2026-11', nov);
  assert.equal(line, 'Facture 11/2026 : loyer 3 000, eau 37,50, électricité 120, ménage 25, minuterie 5 = 3 187,50 MAD');
  assert.deepEqual(parseHistory(line)['2026-11'], nov);
  let note = 'Relance loyer (WhatsApp) le 02/11/2026\n';
  note = withHistory(note, '2026-11', nov);
  note = withHistory(note, '2026-10', { loyer: 3000, eau: 30, elec: 90, menage: 25, minuterie: 5 });
  assert.equal(previousOf(note, '2026-12').month, '2026-11');
  assert.equal(previousOf(note, '2026-12').eau, 37.5);
  assert.equal(previousOf(note, '2026-11').eau, 30);
  assert.equal(previousOf(note, '2026-10'), null);
  assert.ok(note.includes('Relance loyer (WhatsApp)'), 'le reste de la note est conservé');
});

test('revalider un mois remplace sa ligne (pas de doublon) et recharge ses valeurs', () => {
  let note = withHistory('', '2026-12', { loyer: 3000, eau: 10, elec: 20, menage: 25, minuterie: 5 });
  note = withHistory(note, '2026-12', { loyer: 3000, eau: 11, elec: 22, menage: 25, minuterie: 5 });
  assert.equal(note.split('\n').filter((l) => l.startsWith('Facture 12/2026')).length, 1);
  assert.equal(initialValues({ loyer: 3000, note }, '2026-12').eau, 11);
});

test('contenu de la facture', () => {
  const inv = buildInvoice({ tenant: { nom: 'Ahmed B.' }, month: '2026-12', values: { loyer: 3000, eau: 40, elec: 120, menage: 25, minuterie: 5 }, due: '2026-12-05', projet: 'Résidence Test', lot: 'Studio 3' });
  assert.deepEqual(inv.rows.map((r) => r.label), ['Montant loyer', 'Charges eau', 'Charges électricité', 'Ménage', 'Minuterie']);
  assert.equal(inv.total, 3190);
  assert.equal(inv.tenant, 'Ahmed B.');
});
