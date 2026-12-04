// Lecteur générique de relevés : formats de plusieurs banques (modélisés), CSV / Excel / PDF, choix manuel des colonnes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGenericRows, parsePdfGeneric, guessLayout, parseAnyFile } from '../app/js/bankstmt.js';
import { parseStatementFile } from '../app/js/statement.js';
import { parseCsvRows } from '../app/js/revolut.js';

const csv = (text, opts = {}) => { const rows = parseCsvRows(text); return parseGenericRows(rows, { decimalHint: rows.delimiter === ';' ? ',' : '', ...opts }); };
const enc = (s) => new TextEncoder().encode(s);

test('Crédit Agricole : préambule, Débit / Crédit en colonnes, virgule décimale, dd/mm/yyyy', () => {
  const r = csv(`Compte courant;00012345678\nSolde au 31/10/2025;1 234,56\n\nDate;Libellé;Débit euros;Crédit euros;\n03/10/2025;PAIEMENT PAR CARTE CARREFOUR MARKET;45,60;;\n05/10/2025;VIREMENT SALAIRE ACME;;2 850,00;\n"12/10/2025";PRELEVEMENT EDF;78,30;;\n`);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.lines.map((l) => [l.date, l.montant, l.devise]), [['2025-10-03', -45.6, 'EUR'], ['2025-10-05', 2850, 'EUR'], ['2025-10-12', -78.3, 'EUR']]);
  assert.match(r.lines[0].libelle, /CARREFOUR/); assert.ok(r.lines.every((l) => l.hash && l.source === 'Banque'));
});
test('Société Générale : montant signé, détail de l’écriture joint au libellé', () => {
  const r = csv(`Date de l'opération;Libellé;Détail de l'écriture;Montant de l'opération;Devise\n02/10/2025;CARTE X1234 BOULANGERIE;PAIEMENT CB 0210 PARIS;-3,40;EUR\n03/10/2025;VIR SEPA SALAIRE;SOCIETE ABC;2100,00;EUR\n`);
  assert.deepEqual(r.lines.map((l) => l.montant), [-3.4, 2100]);
  assert.match(r.lines[0].libelle, /BOULANGERIE — PAIEMENT CB/);
});
test('Boursorama : colonnes dateOp / dateVal / label / amount, guillemets', () => {
  const r = csv(`dateOp;dateVal;label;category;categoryParent;supplierFound;amount;comment;accountNum;accountLabel;accountbalance\n2025-10-02;2025-10-02;"CARTE 01/10 UBER EATS";Restaurants;Alimentation;uber eats;-23,90;;00040;Compte;1000,00\n2025-10-03;2025-10-03;"VIR SALAIRE";Salaire;Revenus;;1800,00;;00040;Compte;2800,00\n`);
  assert.deepEqual(r.lines.map((l) => [l.date, l.montant, l.solde]), [['2025-10-02', -23.9, 1000], ['2025-10-03', 1800, 2800]]);
});
test('N26 : séparateur virgule, décimale point, Payee + Payment reference', () => {
  const r = csv(`"Date","Payee","Account number","Transaction type","Payment reference","Amount (EUR)","Amount (Foreign Currency)"\n"2025-10-04","Spotify","","Presentment","Abo octobre","-10.99","",\n"2025-10-06","Employeur SAS","DE89","Income","Salaire","2400.50",""\n`);
  assert.deepEqual(r.lines.map((l) => l.montant), [-10.99, 2400.5]);
  assert.match(r.lines[0].libelle, /Spotify/);
});
test('Qonto : lignes refusées écartées, montant total TTC', () => {
  const r = csv(`Statut;Date de l'opération (UTC);Contrepartie;Montant total (TTC);Devise;Référence\nExécutée;2025-10-04 09:12:00;OVH;-12,00;EUR;Facture\nRefusée;2025-10-05 10:00:00;Amazon;-99,00;EUR;\nExécutée;2025-10-06 12:00:00;Client Client A;3500,00;EUR;FA-12\n`);
  assert.equal(r.lines.length, 2); assert.equal(r.skipped.length, 1); assert.match(r.skipped[0].reason, /refus/);
});
test('Colonne « Sens » D / C avec montant non signé', () => {
  const r = csv(`Date;Libellé;Montant;Sens\n01/10/2025;LOYER;750,00;D\n02/10/2025;SALAIRE;2000,00;C\n`);
  assert.deepEqual(r.lines.map((l) => l.montant), [-750, 2000]);
});
test('banque marocaine : milliers à l’espace, devise du relevé fournie (MAD)', () => {
  const r = csv(`Date opération;Date valeur;Libellé;Débit;Crédit;Solde\n03/10/2025;03/10/2025;RETRAIT GAB;1 500,00;;12 340,10\n05/10/2025;05/10/2025;VIREMENT RECU LOYER;;4 200,00;16 540,10\n`, { fallbackCurrency: 'MAD' });
  assert.deepEqual(r.lines.map((l) => [l.date, l.montant, l.devise]), [['2025-10-03', -1500, 'MAD'], ['2025-10-05', 4200, 'MAD']]);
});
test('sans titres de colonnes : colonnes devinées par le contenu, avertissement', () => {
  const r = csv(`12/10/2025;-45,60;CB CARREFOUR MARKET PARIS;\n13/10/2025;-12,00;CB BOULANGERIE DUPONT;\n14/10/2025;2000,00;VIREMENT SALAIRE ENTREPRISE;\n15/10/2025;-30,00;CB PHARMACIE;\n`);
  assert.equal(r.lines.length, 4); assert.deepEqual(r.lines.map((l) => l.montant), [-45.6, -12, 2000, -30]);
  assert.ok(r.warnings.some((w) => /devinés/.test(w)));
  assert.match(r.lines[2].libelle, /SALAIRE/);
});
test('anti-doublon : deux achats identiques le même jour restent distincts, ré-import = mêmes empreintes', () => {
  const t = `Date;Libellé;Montant\n01/10/2025;CAFE;-2,50\n01/10/2025;CAFE;-2,50\n`;
  const a = csv(t), b = csv(t);
  assert.equal(new Set(a.lines.map((l) => l.hash)).size, 2); assert.deepEqual(a.lines.map((l) => l.hash), b.lines.map((l) => l.hash));
});
test('colonnes non reconnues : message + données pour le choix manuel, puis lecture avec le choix', () => {
  const r = csv(`Alpha;Beta;Gamma\nfoo;bar;baz\nqux;quux;corge\n`);
  assert.ok(r.error && r.mapping); assert.deepEqual(r.mapping.headers, ['Alpha', 'Beta', 'Gamma']);
  const rows = parseCsvRows(`Jour;Truc;Somme à payer\n01/10/2025;ACHAT;-9,90\n02/10/2025;PAIE;1000,00\n`);
  const r2 = parseGenericRows(rows, { decimalHint: ',', mapping: { index: 0, date: 0, label: [1], amount: 2 } });
  assert.deepEqual(r2.lines.map((l) => l.montant), [-9.9, 1000]);
  const r3 = parseGenericRows(rows, { decimalHint: ',', mapping: { index: 0, date: 0, label: [1], debit: 2 } });
  assert.deepEqual(r3.lines.map((l) => l.montant), [-9.9, -1000]);
});
test('statement.js : un relevé Revolut garde son lecteur dédié ; un autre fichier passe au lecteur générique', async () => {
  const rv = await parseStatementFile(enc(`Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance\nCARD_PAYMENT,Current,2025-10-01 10:00:00,2025-10-02 10:00:00,Uber,-12.50,0.00,EUR,COMPLETED,100.00\n`), { name: 'revolut.csv' });
  assert.equal(rv.lines[0].source, 'Revolut');
  const bk = await parseStatementFile(enc(`Date;Libellé;Débit;Crédit\n01/10/2025;LOYER;750,00;\n`), { name: 'releve.csv' });
  assert.equal(bk.lines[0].source, 'Banque'); assert.equal(bk.lines[0].montant, -750);
});
test('encodage Windows-1252 (accents) lu correctement', async () => {
  const bytes = Uint8Array.from([...'Date;Libell\xe9;Montant\n01/10/2025;CAF\xc9 DU COIN;-3,50\n'].map((c) => c.charCodeAt(0)));
  const r = await parseAnyFile(bytes, { name: 'x.csv' });
  assert.match(r.lines[0].libelle, /CAFÉ DU COIN/);
});

// ---- PDF : éléments de texte (x, y, largeur) comme les fournit pdf.js
const W = (s) => s.length * 5;
const it = (str, x, y, page = 1) => ({ str, x, y, w: W(str), page });
const right = (str, xr, y) => ({ str, x: xr - W(str), y, w: W(str), page: 1 });
const header = (y) => [it('Date', 40, y), it('Libellé', 110, y), right('Débit', 440, y), right('Crédit', 520, y), right('Solde', 590, y)];
test('PDF : colonnes Date / Libellé / Débit / Crédit / Solde, dates sans année, ligne de suite', () => {
  const items = [it('RELEVÉ DE COMPTE du 01/10/2025 au 31/10/2025 - montants en euros', 40, 800), ...header(760),
    it('ANCIEN SOLDE', 110, 740), right('1 000,00', 590, 740),
    it('03/10', 40, 720), it('PAIEMENT CB CARREFOUR', 110, 720), right('45,60', 440, 720), right('954,40', 590, 720),
    it('CARTE 4974', 110, 708),
    it('05/10', 40, 690), it('VIR SALAIRE ACME', 110, 690), right('2 850,00', 520, 690), right('3 804,40', 590, 690),
    it('NOUVEAU SOLDE', 110, 660), right('3 804,40', 590, 660)];
  const r = parsePdfGeneric(items);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.lines.map((l) => [l.date, l.montant, l.devise, l.solde]), [['2025-10-03', -45.6, 'EUR', 954.4], ['2025-10-05', 2850, 'EUR', 3804.4]]);
  assert.match(r.lines[0].libelle, /CARREFOUR.*CARTE 4974/);
});
test('PDF : dates complètes, montant signé dans une seule colonne « Montant »', () => {
  const items = [it('Date', 40, 760), it('Description', 120, 760), right('Montant', 500, 760), right('Solde', 580, 760),
    it('12/10/2025', 40, 740), it('Netflix', 120, 740), right('-13,49', 500, 740), right('500,00', 580, 740),
    it('14/10/2025', 40, 720), it('Remboursement ami', 120, 720), right('+25,00', 500, 720), right('525,00', 580, 720)];
  const r = parsePdfGeneric(items);
  assert.deepEqual(r.lines.map((l) => [l.date, l.montant]), [['2025-10-12', -13.49], ['2025-10-14', 25]]);
});
test('PDF : en janvier, un relevé qui commence en décembre garde la bonne année', () => {
  const items = [it('Période du 15/12/2025 au 14/01/2026', 40, 800), ...header(760), it('20/12', 40, 740), it('ACHAT NOEL', 110, 740), right('80,00', 440, 740), it('05/01', 40, 720), it('SALAIRE', 110, 720), right('1 500,00', 520, 720)];
  const r = parsePdfGeneric(items);
  assert.deepEqual(r.lines.map((l) => l.date), ['2025-12-20', '2026-01-05']);
});
test('PDF illisible : message clair (pas d’exception)', () => {
  const r = parsePdfGeneric([it('Bonjour, ceci n’est pas un relevé', 40, 800)]);
  assert.ok(/CSV ou Excel/.test(r.error));
});
test('guessLayout : renvoie null sur un fichier sans date', () => {
  assert.equal(guessLayout([['a', 'b', 'c'], ['d', 'e', 'f']]), null);
});
