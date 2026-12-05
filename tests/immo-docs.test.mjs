// Documents locatifs : contenu bilingue et PDF valide. node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPayload, shareMessage, periodeAr } from '../app/js/immo-docs.js';
import { makePdf } from '../app/js/pdf-lite.js';

const e = { month: '2026-11', loyerDu: 2000, charges: 150, extras: [{ libelle: 'Ménage', montant: 25 }], du: 2175, paye: 2175, reste: 0, dueDate: '2026-11-05', joursRetard: 20 };
const ten = { nom: 'Sara', lot: '01. Studio', contact: '+212600000000', email: 's@x.ma' };
const B = { nom: 'Mohamed H.', ville: 'Casablanca' };

test('quittance : lignes (loyer, charges, lignes du bail), totaux, textes français et arabe', () => {
  const p = buildPayload('quittance', { e, ten, bailleur: B, projet: 'Amal', date: '2026-11-06' });
  assert.equal(p.titreFr, 'QUITTANCE DE LOYER'); assert.equal(p.titreAr, 'وصل أداء الكراء');
  assert.deepEqual(p.lignes.map((l) => [l.fr, l.ar]), [['Loyer novembre 2026', 'الكراء نونبر 2026'], ['Charges', 'التكاليف'], ['Ménage', 'النظافة']]);
  assert.equal(p.total, 2175); assert.match(p.texteFr, /donne quittance/); assert.match(p.texteAr, /إبراء لذمته/);
  assert.equal(periodeAr('2026-11'), 'نونبر 2026');
  assert.match(shareMessage({ ...p, numero: 'QU-2026-0001' }), /quittance \(novembre 2026, n° QU-2026-0001\)[\s\S]*السلام عليكم Sara/);
});

test('reçu partiel, avis (date d\'échéance), relances par niveau, révision, régularisation', () => {
  assert.match(buildPayload('recu', { e: { ...e, paye: 1000, reste: 1175 }, ten, bailleur: B, date: '2026-11-06' }).texteFr, /ne vaut pas quittance/);
  const av = buildPayload('avis', { e: { ...e, paye: 0, reste: 2175 }, ten, bailleur: B, date: '2026-11-01' });
  assert.ok(av.dueDateLabel && /au plus tard/.test(av.texteFr));
  assert.equal(buildPayload('relance', { e, ten, niveau: 1, date: '2026-11-20' }).titreFr, 'RAPPEL DE LOYER');
  assert.match(buildPayload('relance', { e, ten, niveau: 2, date: '2026-11-20' }).texteFr, /20 jours de retard/);
  const md = buildPayload('relance', { e, ten, niveau: 3, date: '2026-12-20' });
  assert.equal(md.titreFr, 'MISE EN DEMEURE'); assert.equal(md.titreAr, 'إنذار بالأداء');
  const rv = buildPayload('revision', { ten, revision: { date: '2027-01-01', avant: 2000, apres: 2160, taux: 8 }, date: '2026-12-01' });
  assert.equal(rv.total, 2160); assert.match(rv.texteAr, /مراجعة مبلغ الكراء/);
  const rg = buildPayload('regularisation', { ten, regul: { from: '2026-01', to: '2026-06', quotePart: 1600, provisions: 150, solde: 1450 }, date: '2026-07-01' });
  assert.equal(rg.reste, 1450); assert.match(rg.texteFr, /restant dû/);
});

test('PDF : en-tête, une page par document, table des positions (xref) exacte', () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pdf = makePdf([{ jpeg, w: 10, h: 10 }, { jpeg, w: 10, h: 10 }], { title: 'Quittances' });
  const s = Buffer.from(pdf).toString('latin1');
  assert.ok(s.startsWith('%PDF-1.4')); assert.ok(s.trimEnd().endsWith('%%EOF'));
  assert.match(s, /\/Count 2/);
  const xref = s.slice(s.lastIndexOf('xref'));
  const offsets = xref.split('\n').slice(3).filter((l) => / 00000 n $/.test(l)).map((l) => parseInt(l, 10));
  offsets.forEach((o, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, o), `objet ${i + 1} à la position ${o}`));
  assert.equal(Number(s.slice(s.lastIndexOf('startxref') + 10).trim().split('\n')[0]), s.lastIndexOf('xref\n0'));
});
