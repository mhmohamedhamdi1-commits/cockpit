// Calculs purs de l'accueil « Finance » (sans DOM ni état global) : chiffres du mois, moyennes, rythme de dépense, ventilations.
// Tout est en euros, sur des opérations déjà filtrées (Perso). Les règles sont celles de calc.summarize :
//   • Courant = revenus / dépenses (le résultat) ; • Investissement = hors résultat (dépense = investi, revenu = désinvesti) ; • Financement ignoré.
import { addMonths, monthsBetween } from './util.js';

export const monthOf = (d) => String(d).slice(0, 7);
const v = (t) => t.montantEur;

export function sumTx(list) {
  let rev = 0, dep = 0, inv = 0;
  for (const t of list) {
    if (t.nature === 'Courant') { if (t.sens === 'Revenu') rev += v(t); else dep += v(t); }
    else if (t.nature === 'Investissement') inv += t.sens === 'Dépense' ? v(t) : -v(t);
  }
  return { rev, dep, inv, res: rev - dep, rate: rev > 0 ? (rev - dep) / rev : null };
}

// Les n derniers mois se terminant à `end` (inclus), du plus ancien au plus récent
export const lastMonths = (end, n) => Array.from({ length: n }, (_, i) => addMonths(end, i - n + 1));

export function monthlySeries(tx, months) {
  const by = new Map(months.map((m) => [m, []]));
  for (const t of tx) { const a = by.get(monthOf(t.date)); if (a) a.push(t); }
  return months.map((key) => ({ key, ...sumTx(by.get(key)) }));
}

// Moyennes mensuelles sur les 12 derniers MOIS COMPLETS (le mois en cours, incomplet, fausserait la moyenne), sans compter les mois
// d'avant la 1re opération. S'il n'y a aucun mois complet, on prend le mois en cours (partial: true).
export function averages(tx, today, n = 12) {
  const cur = monthOf(today);
  const first = tx.reduce((m, t) => (m === '' || t.date < m ? t.date : m), '');
  if (!first) return { months: 0, rev: 0, dep: 0, epargne: 0, tauxEpargne: null, tauxInvest: null, partial: true, from: cur, to: cur };
  let months = lastMonths(addMonths(cur, -1), n).filter((m) => m >= monthOf(first));
  let partial = false;
  if (!months.length) { months = [cur]; partial = true; }
  const set = new Set(months);
  const s = sumTx(tx.filter((t) => set.has(monthOf(t.date))));
  const k = months.length;
  return { months: k, rev: s.rev / k, dep: s.dep / k, epargne: s.res / k, tauxEpargne: s.rev > 0 ? s.res / s.rev : null, tauxInvest: s.rev > 0 ? s.inv / s.rev : null, partial, from: months[0], to: months[k - 1] };
}

export const daysInMonth = (m) => new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();

// Rythme de dépense du mois en cours : « à ce rythme tu finis le mois à … » (fiable à partir du 5 du mois)
export function paceForecast(depSoFar, today) {
  const day = +today.slice(8, 10), days = daysInMonth(monthOf(today));
  return { day, days, perDay: day ? depSoFar / day : 0, projected: day >= 5 ? (depSoFar / day) * days : null };
}

// ---------- ventilations ----------
export const KINDS = {
  rev: { label: 'Revenus', match: (t) => t.nature === 'Courant' && t.sens === 'Revenu' },
  dep: { label: 'Dépenses', match: (t) => t.nature === 'Courant' && t.sens === 'Dépense' },
  inv: { label: 'Investi', match: (t) => t.nature === 'Investissement' },
};
const signed = (kind, t) => (kind === 'inv' ? (t.sens === 'Dépense' ? v(t) : -v(t)) : v(t));

// Ventilation d'un indicateur : revenus → par source ; dépenses → par groupe (puis catégories) ; investi → par catégorie.
// Retour : [{ label, value, share, cats: [{ label, value }] }] du plus grand au plus petit.
export function breakdown(list, kind, groupOf = () => 'Autres') {
  const rows = new Map();
  let total = 0;
  for (const t of list) {
    if (!KINDS[kind].match(t)) continue;
    const x = signed(kind, t);
    const g = kind === 'dep' ? groupOf(t) : t.categorie;
    const r = rows.get(g) || { label: g, value: 0, cats: new Map() };
    r.value += x; total += x;
    r.cats.set(t.categorie, (r.cats.get(t.categorie) || 0) + x);
    rows.set(g, r);
  }
  return [...rows.values()].sort((a, b) => b.value - a.value).map((r) => ({
    label: r.label, value: r.value, share: total ? r.value / total : 0,
    cats: [...r.cats.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value),
  }));
}

// Opérations d'un indicateur (filtre optionnel par groupe et/ou catégorie)
export function opsOf(list, kind, { group, cat, groupOf = () => 'Autres' } = {}) {
  return list.filter((t) => KINDS[kind].match(t) && (!cat || t.categorie === cat) && (!group || (kind === 'dep' ? groupOf(t) : t.categorie) === group));
}

// Périodes proposées par le filtre simplifié
export function periodChoices(today, firstMonth) {
  const cur = monthOf(today), y = +cur.slice(0, 4);
  return [
    { id: 'cur', label: 'Ce mois-ci', from: cur, to: cur },
    { id: 'prev', label: 'Mois dernier', from: addMonths(cur, -1), to: addMonths(cur, -1) },
    { id: '3m', label: '3 derniers mois', from: addMonths(cur, -2), to: cur },
    { id: 'ytd', label: `Depuis janvier ${y}`, from: `${y}-01`, to: cur },
    { id: 'y-1', label: `Année ${y - 1}`, from: `${y - 1}-01`, to: `${y - 1}-12` },
    { id: 'all', label: 'Tout l’historique', from: firstMonth && firstMonth < cur ? firstMonth : cur, to: cur },
  ];
}
export { monthsBetween };
