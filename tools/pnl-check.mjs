#!/usr/bin/env node
// Vérifie que la formule CashFlow de Cockpit (core.cashflowSeries) redonne, mois par mois, la ligne CashFlow du classeur Excel.
//   node tools/pnl-check.mjs "<chemin>/01. [PERSO] Suivi PnL (EUR).xlsx"
import fs from 'node:fs';
import * as XLSX from 'xlsx';
import { cashflowSeries } from '../app/js/core.js';
const file = process.argv[2];
if (!file) { console.error('Usage : node tools/pnl-check.mjs <classeur.xlsx>'); process.exit(2); }
const wb = XLSX.read(fs.readFileSync(file), { cellFormula: true });
const ser = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10);
const txs = [];
const read = (sheet, sens) => {
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, raw: true });
  const h = rows[0].map((x) => String(x || '').trim()); const iT = h.findIndex((x) => /^type/i.test(x)), iA = h.indexOf('Amount'), iP = h.indexOf('Date');
  for (const r of rows.slice(1)) { if (!r[iT] || typeof r[iA] !== 'number' || typeof r[iP] !== 'number') continue; txs.push({ date: ser(r[iP]), sens, categorie: String(r[iT]), montantEur: r[iA] }); }
};
read('Revenues', 'Revenu'); read('Expenses', 'Dépense');
const mine = new Map(cashflowSeries(txs).map((x) => [x.month, x]));
const ws = wb.Sheets.Reporting;
let n = 0, bad = 0, last = null;
for (let c = 1; c < 140; c++) {
  const col = XLSX.utils.encode_col(c), h = ws[col + '1'];
  if (!h || typeof h.v !== 'number' || h.v < 43000 || h.v > 50000) continue;
  const m = ser(h.v).slice(0, 7), cf = ws[col + '67'] && ws[col + '67'].v, mo = mine.get(m);
  if (!mo || typeof cf !== 'number') continue;
  n++; last = { m, excel: cf, cockpit: mo.cashflow };
  if (Math.abs(cf - mo.cashflow) > 0.5) { bad++; if (bad <= 8) console.log(`❌ ${m} : Excel ${cf.toFixed(2)} ≠ Cockpit ${mo.cashflow.toFixed(2)}`); }
}
console.log(`${n} mois comparés, ${bad} écart(s).`, last ? `Dernier mois ${last.m} : Excel ${last.excel.toFixed(2)} / Cockpit ${last.cockpit.toFixed(2)}` : '');
process.exit(bad ? 1 : 0);
