// Moteur du « Reporting » façon Excel (pur, testé dans tests/report.test.mjs).
// Colonnes : année précédente (total), les 12 mois de l'année choisie, total de l'année, année suivante.
// Lignes : une spécification (sections, détails dépliables, totaux, formules, soldes de fin de période, pourcentages).
//   • reportPerso : reproduit la feuille « Reporting » perso (ligne 01. [PERSO] Suivi PnL) : Revenu, Dépense courante,
//     Dépense exceptionnelle, Résultat, Projets & Investissement, Impôts IR, CashFlow (formule Excel), Patrimoine, % Épargne.
//   • reportImmo  : même présentation pour l'immobilier : Revenus, Dépenses d'exploitation, Résultat d'exploitation,
//     Investissement, Financement, Trésorerie du projet, Taux d'occupation, % Marge.
import { PNL_IMPOTS_DEPUIS } from './core.js';
import { roleOf } from './roles.js';

const MS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const pad = (n) => String(n).padStart(2, '0');
const monthEnd = (k) => { const d = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7), 0)); return `${k}-${pad(d.getUTCDate())}`; };
const norm = (s) => String(s || '').trim().toLowerCase();
// les lignes du rapport se définissent par le RÔLE de la catégorie (voir roles.js), jamais par son libellé
const isImpot = (t) => roleOf(t) === 'impot';
const isInvest = (t) => roleOf(t) === 'invest';

// Colonnes du rapport pour une année
export function columns(year, today) {
  const cur = String(today || '').slice(0, 7);
  const cols = [{ key: `Y${year - 1}`, kind: 'year', year: year - 1, label: String(year - 1), from: `${year - 1}-01`, to: `${year - 1}-12` }];
  for (let m = 1; m <= 12; m++) { const k = `${year}-${pad(m)}`; cols.push({ key: k, kind: 'month', label: `${MS[m - 1]}-${String(year).slice(2)}`, from: k, to: k, current: k === cur, future: k > cur }); }
  cols.push({ key: `Y${year}`, kind: 'year', year, label: String(year), from: `${year}-01`, to: `${year}-12`, current: true });
  cols.push({ key: `Y${year + 1}`, kind: 'year', year: year + 1, label: String(year + 1), from: `${year + 1}-01`, to: `${year + 1}-12`, future: `${year + 1}-01` > cur });
  return cols;
}
// Date de fin d'une colonne (pour les soldes) : fin de période, ou aujourd'hui si la période est en cours ; null si elle est future
function endOf(col, today) {
  const end = monthEnd(col.to);
  if (col.from > today.slice(0, 7)) return null;
  return end > today ? today : end;
}

// Somme par colonne : value(t) pour les opérations retenues
function sumBy(list, cols, value) {
  const out = Object.fromEntries(cols.map((c) => [c.key, 0]));
  for (const t of list) {
    const m = t.date.slice(0, 7), v = value(t);
    if (!v) continue;
    for (const c of cols) if (m >= c.from && m <= c.to) out[c.key] += v;
  }
  return out;
}
const addV = (cols, ...vs) => Object.fromEntries(cols.map((c) => [c.key, vs.reduce((s, v) => s + (v[c.key] || 0), 0)]));
const subV = (cols, a, b) => Object.fromEntries(cols.map((c) => [c.key, (a[c.key] || 0) - (b[c.key] || 0)]));
const divV = (cols, a, b) => Object.fromEntries(cols.map((c) => [c.key, b[c.key] ? a[c.key] / b[c.key] : null]));

// Lignes de détail regroupées (un groupe = une ligne, ses catégories = lignes dépliables)
function groupRows(list, cols, groups, value, { cls = 'k-detail', parent = '', kind = '' } = {}) {
  const rows = [];
  for (const g of groups) {
    const mine = list.filter(g.match);
    const vals = sumBy(mine, cols, value);
    const cats = [...new Set(mine.map((t) => t.categorie))].sort((a, b) => a.localeCompare(b, 'fr'));
    const id = `${parent}${g.label}`;
    rows.push({ id, label: g.label, values: vals, cls, kind, cats, expandable: cats.length > 1 || (cats.length === 1 && norm(cats[0]) !== norm(g.label)) });   // kind/cats : ce que le clic sur une cellule détaille
    for (const c of cats) rows.push({ id: `${id}/${c}`, parent: id, label: c, values: sumBy(mine.filter((t) => t.categorie === c), cols, value), cls: 'k-sub', kind, cats: [c] });
  }
  return rows;
}

// =====================================================================================
// PERSO — même découpage que la feuille Reporting ; mêmes règles que le CashFlow (core.cashflowSeries)
// =====================================================================================
const REV_ROWS = [['Revenu entreprise', 'rev_travail'], ['Revenu immobilier', 'rev_immo'], ['Revenu boursier', 'rev_bourse'], ['Revenu Football', 'rev_football'], ['e-commerce', 'rev_ecommerce']];

// ctx = { tx (Perso, montantEur), groupOf(t), categories (facultatif : lignes d'investissement même à zéro), today, year, patrimoineAt(date) }
export function reportPerso(ctx) {
  const { today, year } = ctx;
  const cols = columns(year, today);
  const tx = ctx.tx.filter((t) => t.activite === 'Perso');
  const eurV = (t) => Number(t.montantEur) || 0;
  const rev = tx.filter((t) => t.sens === 'Revenu');
  const dep = tx.filter((t) => t.sens === 'Dépense');
  const depC = dep.filter((t) => !isInvest(t) && !isImpot(t));
  const grp = (t) => ctx.groupOf(t) || 'Autres';   // groupe d'affichage de la catégorie (libellé libre : ne sert qu'à regrouper les lignes)
  const uc = (l) => [...new Set(l.map((t) => t.categorie))];   // catégories d'une liste (détail au clic)

  // revenus : une ligne par rôle de revenu, le reste dans « Autres »
  const revRoles = new Set(REV_ROWS.map(([, r]) => r));
  const revGroups = [...REV_ROWS.map(([label, role]) => ({ label, match: (t) => roleOf(t) === role })), { label: 'Autres', match: (t) => !revRoles.has(roleOf(t)) }];
  const revRows = groupRows(rev, cols, revGroups, eurV, { parent: 'rev:', kind: 'rev' });
  const revTot = sumBy(rev, cols, eurV);

  // dépenses : « exceptionnelles » = catégories de rôle exceptionnel ; chaque groupe de catégories forme une ligne, classées par montant de l'année
  const courante = depC.filter((t) => roleOf(t) !== 'exceptionnel');
  const except = depC.filter((t) => roleOf(t) === 'exceptionnel');
  const byGroup = (list) => [...new Set(list.map(grp))].map((label) => ({ label, match: (t) => grp(t) === label, tot: Math.abs(sumBy(list.filter((t) => grp(t) === label), cols, eurV)[`Y${year}`] || 0) }))
    .sort((a, b) => b.tot - a.tot || a.label.localeCompare(b.label, 'fr'));
  const courRows = groupRows(courante, cols, byGroup(courante), eurV, { parent: 'dc:', cls: 'k-detail k-dc', kind: 'dep' });
  const excRows = groupRows(except, cols, byGroup(except), eurV, { parent: 'de:', cls: 'k-detail k-dc', kind: 'dep' });
  const courTot = sumBy(courante, cols, eurV), excTot = sumBy(except, cols, eurV), depTot = addV(cols, courTot, excTot);
  const resultat = subV(cols, revTot, depTot);

  const inv = dep.filter((t) => isInvest(t));
  const invLabels = [...new Set([...(ctx.categories || []).filter((c) => c.activite === 'Perso' && c.sens === 'Dépense' && c.role === 'invest' && !c.deleted_at).map((c) => c.categorie), ...inv.map((t) => t.categorie)])];
  const invRows = invLabels.map((c) => ({ id: 'inv:' + c, label: c, values: sumBy(inv.filter((t) => t.categorie === c), cols, eurV), cls: 'k-detail', kind: 'inv', cats: [c] }));
  const invTot = sumBy(inv, cols, eurV);
  const impTot = sumBy(dep.filter((t) => isImpot(t) && t.date.slice(0, 7) >= PNL_IMPOTS_DEPUIS), cols, eurV);

  // CashFlow (formule de la feuille) : cumul depuis le 1er mois de (revenus − dépenses − projets & investissement − impôts)
  const months = [...new Set(tx.map((t) => t.date.slice(0, 7)))].sort();
  const flowOf = (k) => (k >= (months[0] || '9999') ? 1 : 0);
  const monthlyNet = {};
  for (const t of tx) {
    const k = t.date.slice(0, 7), v = eurV(t);
    let d = 0;
    if (t.sens === 'Revenu') d = v; else if (isImpot(t)) d = k >= PNL_IMPOTS_DEPUIS ? -v : 0; else d = -v;
    monthlyNet[k] = (monthlyNet[k] || 0) + d;
  }
  const cashAt = (k) => {   // cashflow à la fin du mois k
    let s = 0; for (const [m, v] of Object.entries(monthlyNet)) if (m <= k) s += v;
    return flowOf(k) ? s : null;
  };
  const stock = (fn) => Object.fromEntries(cols.map((c) => { const end = endOf(c, today); return [c.key, end == null ? null : fn(end.slice(0, 7), end)]; }));
  const cashflow = stock((k) => cashAt(k));
  const patrimoine = stock((k, end) => (ctx.patrimoineAt ? ctx.patrimoineAt(end) : null));
  const epargne = divV(cols, resultat, revTot);

  const rows = [
    ...revRows, { id: 'revenu', label: 'Revenu', values: revTot, cls: 'k-tot k-rev', kind: 'rev', cats: uc(rev) },
    ...courRows, { id: 'depc', label: 'Dépense courante', values: courTot, cls: 'k-tot k-dep', kind: 'dep', cats: uc(courante) },
    ...excRows, { id: 'depe', label: 'Dépense exceptionnelle', values: excTot, cls: 'k-tot k-dep', kind: 'dep', cats: uc(except) },
    { id: 'dept', label: 'Dépense totale', values: depTot, cls: 'k-tot k-dept', kind: 'dep', cats: uc([...courante, ...except]) },
    { id: 'res', label: 'Résultat', values: resultat, cls: 'k-tot k-res', open: 'res' },
    ...invRows, { id: 'inv', label: 'Projets & Investissement', values: invTot, cls: 'k-tot k-inv', kind: 'inv', cats: uc(inv) },
    { id: 'imp', label: 'Impôts IR', values: impTot, cls: 'k-tot k-imp' },
    { id: 'cf', label: 'CashFlow', values: cashflow, cls: 'k-tot k-cf', stock: true, open: 'cash' },
    { id: 'pat', label: 'Patrimoine', values: patrimoine, cls: 'k-tot k-pat', stock: true, open: 'pat' },
    { id: 'ep', label: '% Épargne', values: epargne, cls: 'k-tot k-pct', pct: true },
  ];
  return { cols, rows, devise: 'EUR' };
}

// =====================================================================================
// IMMOBILIER — même présentation, en MAD, « ma part » ou 100 %
// ctx = { tx (Immobilier), today, year, toMad(t), part(t), occupancyAt(date) }
// =====================================================================================
export function reportImmo(ctx) {
  const { today, year } = ctx;
  const cols = columns(year, today);
  const tx = ctx.tx.filter((t) => t.activite === 'Immobilier');
  const v = (t) => (ctx.toMad(t) || 0) * (ctx.part ? ctx.part(t) : 1);
  const visibleCol = (r) => cols.some((c) => Math.round(r.values[c.key] || 0) !== 0);
  const ranked = (rows) => rows.filter(visibleCol).sort((a, b) => Math.abs(b.values[`Y${year}`] || 0) - Math.abs(a.values[`Y${year}`] || 0) || a.label.localeCompare(b.label, 'fr'));
  const byCat = (list, parent, cls = 'k-detail', val = v) => ranked([...new Set(list.map((t) => t.categorie))].map((c) => ({ id: `${parent}${c}`, label: c, values: sumBy(list.filter((t) => t.categorie === c), cols, val), cls })));
  const rev = tx.filter((t) => t.nature === 'Courant' && t.sens === 'Revenu');
  const dep = tx.filter((t) => t.nature === 'Courant' && t.sens === 'Dépense');
  const inv = tx.filter((t) => t.nature === 'Investissement');
  const fin = tx.filter((t) => t.nature === 'Financement');
  const sgn = (t) => (t.sens === 'Revenu' ? 1 : -1);
  const revTot = sumBy(rev, cols, v), depTot = sumBy(dep, cols, v);
  const resultat = subV(cols, revTot, depTot);
  const invNet = sumBy(inv, cols, (t) => -sgn(t) * v(t));   // dépenses d'investissement − remboursements
  const finNet = sumBy(fin, cols, (t) => sgn(t) * v(t));    // apports + prêts − remboursements − distributions − cautions restituées
  const invRows = byCat(inv, 'inv:', 'k-detail', (t) => -sgn(t) * v(t));
  const finRows = byCat(fin, 'fin:', 'k-detail', (t) => sgn(t) * v(t));
  const stock = (fn) => Object.fromEntries(cols.map((c) => { const end = endOf(c, today); return [c.key, end == null ? null : fn(end)]; }));
  const treso = stock((end) => tx.filter((t) => t.date <= end).reduce((s, t) => s + sgn(t) * v(t), 0));
  const occ = stock((end) => (ctx.occupancyAt ? ctx.occupancyAt(end) : null));
  const marge = divV(cols, resultat, revTot);
  const rows = [
    ...byCat(rev, 'rev:'), { id: 'revenu', label: 'Revenu locatif', values: revTot, cls: 'k-tot k-rev' },
    ...byCat(dep, 'dep:', 'k-detail k-dc'), { id: 'dep', label: 'Dépense d’exploitation', values: depTot, cls: 'k-tot k-dep' },
    { id: 'res', label: 'Résultat d’exploitation', values: resultat, cls: 'k-tot k-res' },
    ...invRows, { id: 'inv', label: 'Investissement', values: invNet, cls: 'k-tot k-inv' },
    ...finRows, { id: 'fin', label: 'Financement net', values: finNet, cls: 'k-tot k-imp' },
    { id: 'treso', label: 'Trésorerie du projet', values: treso, cls: 'k-tot k-cf', stock: true },
    { id: 'occ', label: 'Taux d’occupation', values: occ, cls: 'k-tot k-pat', pct: true, stock: true },
    { id: 'marge', label: '% Marge', values: marge, cls: 'k-tot k-pct', pct: true },
  ];
  return { cols, rows, devise: 'MAD' };
}
