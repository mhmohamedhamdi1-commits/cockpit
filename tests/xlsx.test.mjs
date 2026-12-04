// Tests de l'import / export Excel sur un classeur fictif fabriqué à partir de tests/mockdata.mjs.
// Vérifie : lecture complète, aucune erreur, aller-retour export -> import sans perte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { parseWorkbook, buildWorkbook, parseDate, dateToSerial, serialToDate } from '../app/js/xlsxio.js';
import { TABLES, fromDb } from '../app/js/schema.js';

// Classeur de démonstration fabriqué à partir des données fictives (aucune donnée réelle) : même format que l'export de l'application
import { buildMockDb } from './mockdata.mjs';
const mockData = () => {
  const db = buildMockDb(), data = {};
  for (const t of TABLES) data[t.key] = (db[t.key] || []).map((r) => { const o = fromDb(t, r); if (t.key === 'categories' || t.key === 'params') delete o.id; return o; });
  return data;
};
const sampleBuf = () => XLSX.write(buildWorkbook(XLSX, mockData()), { type: 'buffer', bookType: 'xlsx' });

test('conversion de dates Excel', () => {
  assert.equal(serialToDate(dateToSerial('2026-11-24')), '2026-11-24');
  assert.equal(parseDate(46350), serialToDate(46350));
  assert.equal(parseDate('24/11/2026'), '2026-11-24');
  assert.equal(parseDate('2026-11-24T00:00:00Z'), '2026-11-24');
  assert.equal(parseDate(''), '');
});

test('lecture d\'un classeur exporté : tout est lu, aucune erreur', () => {
  const src = mockData(), r = parseWorkbook(XLSX, sampleBuf());
  assert.deepEqual(r.errors, []);
  for (const k of ['tx', 'categories', 'lots', 'tenants', 'accounts', 'snapshots']) assert.equal(r.counts[k], src[k].length, k);
  assert.equal(r.counts.tx > 100, true);
  assert.ok(r.data.tx.every((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date) && ['Perso', 'Immobilier'].includes(t.activite)));
  assert.equal(r.counts.clients, undefined, 'les onglets Clients / Factures n\'existent plus');
});

test('ancien export : les lignes Entreprise / Freelance sont écartées à l\'import', () => {
  const src = mockData();
  src.tx.push({ ...src.tx[0], id: crypto.randomUUID(), activite: 'Entreprise', categorie: 'Prestations' }, { ...src.tx[0], id: crypto.randomUUID(), activite: 'Freelance' });
  src.categories.push({ activite: 'Entreprise', sens: 'Revenu', categorie: 'Prestations', groupe: 'Revenus', nature: 'Courant', icone: '🧾' });
  const r = parseWorkbook(XLSX, XLSX.write(buildWorkbook(XLSX, src), { type: 'buffer', bookType: 'xlsx' }));
  assert.deepEqual(r.errors, []);
  assert.ok(!r.data.tx.some((t) => t.activite !== 'Perso' && t.activite !== 'Immobilier'));
  assert.ok(!r.data.categories.some((c) => c.activite === 'Entreprise'));
});

test('aller-retour export -> import sans perte', () => {
  const a = parseWorkbook(XLSX, sampleBuf());
  // simule les données telles que l'application les a (id, seq) puis exporte
  const ui = {};
  for (const def of TABLES) {
    ui[def.key] = (a.data[def.key] || []).map((r, i) => fromDb(def, { ...r, id: crypto.randomUUID(), seq: i + 1, version: 1 }));
  }
  const buf = XLSX.write(buildWorkbook(XLSX, ui), { type: 'buffer', bookType: 'xlsx', compression: true });
  const b = parseWorkbook(XLSX, buf);
  assert.deepEqual(b.errors, []);
  for (const def of TABLES) {
    const byId = new Map(ui[def.key].map((r) => [r.id, r]));
    assert.equal(b.data[def.key].length, ui[def.key].length, def.key);
    for (const row of b.data[def.key]) {
      const orig = byId.get(row.id);
      assert.ok(orig, `${def.key} : ligne sans UUID correspondant`);
      const back = fromDb(def, { ...row, seq: orig.seq, version: 1 });
      for (const c of def.cols) assert.deepEqual(back[c.k], orig[c.k], `${def.key}.${c.k}`);
    }
  }
});
