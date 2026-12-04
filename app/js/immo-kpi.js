// Indicateurs d'investisseur immobilier (module PUR : aucun DOM, aucun état global) — en MAD, pour un périmètre (un projet, tous, ma part ou 100 %).
//   tx    : opérations Immobilier du périmètre ; w(t) : poids (ma part ou 1) ; mad(t) : montant en MAD ; cur : mois en cours « AAAA-MM »
// Définitions (affichées telles quelles dans les fiches) :
//   coût investi         = acquisition + travaux (opérations « Investissement », nettes des remboursements de travaux)
//   rendement brut       = loyers des 12 mois ÷ coût investi ;  net = (revenus courants − charges d'exploitation) ÷ coût investi
//   cash-flow            = revenus courants − charges d'exploitation − remboursements de prêt
//   valeur nette du bien = valeur estimée (à défaut le coût) − dette restante + trésorerie du projet
//   ROI sur mes apports  = (valeur nette + retraits déjà perçus − apports) ÷ apports   (non annualisé)
//   cash-on-cash         = cash-flow des 12 mois ÷ apports ;  retour sur capital = années pour récupérer les apports restants au rythme du cash-flow
import { addMonths, sum } from './util.js';
import { roleOf } from './roles.js';

// rôles des catégories (voir roles.js) : le libellé d'une catégorie peut changer sans effet sur ces indicateurs
export const CAT = { loyer: 'loyer', refact: 'charges_refact', pret: 'pret', remb: 'remb_pret', apport: 'apport', retrait: 'distribution' };
const ratio = (a, b) => (b > 0 ? a / b : null);

export function flows(tx, { w = () => 1, mad, cur }) {
  const since = addMonths(cur, -11) + '-01';
  const v = (t) => mad(t) * w(t);
  const win = tx.filter((t) => t.date >= since);
  const S = (list, f) => sum(list.filter(f), v);
  const revC12 = S(win, (t) => t.nature === 'Courant' && t.sens === 'Revenu'), charges12 = S(win, (t) => t.nature === 'Courant' && t.sens === 'Dépense');
  const remb12 = S(win, (t) => roleOf(t) === CAT.remb && t.sens === 'Dépense');
  return {
    cout: sum(tx.filter((t) => t.nature === 'Investissement'), (t) => (t.sens === 'Dépense' ? 1 : -1) * v(t)),
    apports: S(tx, (t) => roleOf(t) === CAT.apport && t.sens === 'Revenu'), retraits: S(tx, (t) => roleOf(t) === CAT.retrait && t.sens === 'Dépense'),
    treso: sum(tx, (t) => (t.sens === 'Revenu' ? 1 : -1) * v(t)),
    dette: Math.max(0, S(tx, (t) => roleOf(t) === CAT.pret && t.sens === 'Revenu') - S(tx, (t) => roleOf(t) === CAT.remb && t.sens === 'Dépense')),
    cumRes: S(tx, (t) => t.nature === 'Courant' && t.sens === 'Revenu') - S(tx, (t) => t.nature === 'Courant' && t.sens === 'Dépense'),
    loyers12: S(win, (t) => roleOf(t) === CAT.loyer && t.sens === 'Revenu'), refact12: S(win, (t) => roleOf(t) === CAT.refact && t.sens === 'Revenu'),
    revC12, charges12, remb12, net12: revC12 - charges12, cash12: revC12 - charges12 - remb12,
  };
}

// valeur : valeur du bien (estimée, sinon coût) pour le périmètre, déjà pondérée ; estimee : true si au moins une valeur est saisie
export function ratios(f, { valeur = 0, estimee = false } = {}) {
  const equity = valeur - f.dette + f.treso;
  const remaining = Math.max(0, f.apports - f.retraits - Math.max(0, f.treso));
  return {
    equity, valeur, estimee, plusValue: estimee ? valeur - f.cout : null,
    rendBrut: ratio(f.loyers12, f.cout), rendNet: ratio(f.net12, f.cout), rendNetValeur: ratio(f.net12, valeur),
    gainFP: f.apports > 0 ? equity + f.retraits - f.apports : null, roiFP: f.apports > 0 ? (equity + f.retraits - f.apports) / f.apports : null,
    cashOnCash: ratio(f.cash12, f.apports), remaining, pctRecovered: f.apports > 0 ? Math.min(1, (f.retraits + Math.max(0, f.treso)) / f.apports) : null,
    paybackYears: f.apports <= 0 ? null : remaining <= 0 ? 0 : f.cash12 > 0 ? remaining / f.cash12 : null,
    ltv: ratio(f.dette, valeur), dscr: f.remb12 > 0 ? f.net12 / f.remb12 : null, chargeRatio: ratio(f.charges12, f.revC12),
  };
}

// Série mensuelle (loyers, revenus courants, charges, remboursements, cash-flow) pour une liste de mois
export function monthly(tx, { w = () => 1, mad }, months) {
  const by = new Map(months.map((m) => [m, { key: m, loyers: 0, revC: 0, charges: 0, remb: 0 }]));
  for (const t of tx) {
    const e = by.get(t.date.slice(0, 7)); if (!e) continue;
    const x = mad(t) * w(t);
    if (t.nature === 'Courant') { if (t.sens === 'Revenu') { e.revC += x; if (roleOf(t) === CAT.loyer) e.loyers += x; } else e.charges += x; }
    else if (roleOf(t) === CAT.remb && t.sens === 'Dépense') e.remb += x;
  }
  return months.map((m) => { const e = by.get(m); return { ...e, net: e.revC - e.charges, cash: e.revC - e.charges - e.remb }; });
}

// Niveau d'un indicateur (vert / orange / rouge) pour colorer les tuiles : seuils usuels de l'immobilier locatif
export const levelRend = (r) => (r == null ? 'flat' : r >= 0.06 ? 'good' : r >= 0.03 ? 'flat' : 'bad');
export const levelOcc = (r) => (r == null ? 'flat' : r >= 0.92 ? 'good' : r >= 0.8 ? 'flat' : 'bad');
export const levelLtv = (r) => (r == null ? 'flat' : r <= 0.5 ? 'good' : r <= 0.7 ? 'flat' : 'bad');
export const levelDscr = (r) => (r == null ? 'flat' : r >= 1.25 ? 'good' : r >= 1 ? 'flat' : 'bad');
