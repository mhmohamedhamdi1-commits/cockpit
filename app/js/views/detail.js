// Fiches de détail de l'accueil « Finance » : un clic sur un chiffre ouvre sa fiche (c'est ici, et pas sur l'accueil, que se trouvent les textes et analyses).
// Navigation par « mailles » : année (12 mois) → mois → groupe → catégorie → opérations. Un bouton retour revient d'un cran.
// Chaque fiche part de la période de l'accueil ; toucher un mois de la frise change de mois sans quitter la fiche.
import { h, icon, clear, eur, money, pct, monthLong, monthLabel, monthShort, addMonths, addDays, monthsBetween, fmtDate, parseAmount, norm } from '../util.js';
import { S, ops, setParam, subscribe } from '../state.js';
import { txs, groupOf, byDateDesc, prevPeriod } from '../calc.js';
import * as core from '../core.js';
import { lineChart, projectionChart, donut, PALETTE } from '../charts.js';
import { modal, field, toast } from '../ui.js';
import { openTxForm } from '../txform.js';
import { txAvatar, amountEl, delta, goalBar } from './common.js';
import { netWorthParts, accountsAt, portfolioNow, comptesAt, valueAt } from '../market.js';
import { sumTx, monthlySeries, lastMonths, averages, paceForecast, breakdown, opsOf, KINDS, monthOf } from '../home-calc.js';
import { cashCalcCard, healthCard, compareCard } from './dashboard.js';

// vrais chiffres seulement : les opérations datées après aujourd'hui n'entrent pas dans revenus / dépenses / résultat (elles sont dans la provision)
const persoTx = () => S.data.tx.filter((t) => t.activite === 'Perso' && t.date <= S.today);
const inScope = (st) => txs({ period: { from: st.from, to: st.to }, activity: 'Perso', real: true });
const nMonths = (st) => monthsBetween(st.from, st.to).length;
export const scopeLabel = (st) => (st.from === st.to ? monthLong(st.from) : `${monthLabel(st.from)} → ${monthLabel(st.to)}`);
export const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${eur(Math.abs(v))}`;
const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');

// Base de comparaison d'une période : le mois en cours est comparé au mois dernier JUSQU'À LA MÊME DATE (sinon un mois incomplet paraîtrait toujours en baisse)
export function compareBase(period) {
  const cur = monthOf(S.today);
  if (period.from === period.to && period.from === cur) {
    const day = S.today.slice(8, 10), prev = addMonths(cur, -1);
    return { list: persoTx().filter((t) => monthOf(t.date) === prev && t.date.slice(8, 10) <= day), label: 'vs mois dernier à la même date', short: 'vs mois dernier' };
  }
  return { list: txs({ period: prevPeriod(period), activity: 'Perso', real: true }), label: period.from === period.to ? 'vs mois précédent' : 'vs période précédente', short: period.from === period.to ? 'vs mois précédent' : 'vs période précédente' };
}

export const LABEL = { rev: 'Revenus', dep: 'Dépenses', res: 'Résultat net', inv: 'Investi', moy: 'Mes moyennes', cash: 'Cashflow', prov: 'Cashflow estimé (Provision)', pat: 'Patrimoine total' };
const PAT_PART = { comptes: 'Comptes bancaires', bourse: 'Bourse', immo: 'Immobilier (ma part)' };

// ---------- ouverture ----------
let active = null;
export function closeDetail() { if (active) active.close(); }

export function openDetail(kind, opts = {}) {
  const { from, to } = opts;
  closeDetail();
  const st = { from: from || S.period.from, to: to || S.period.to, path: [{ ...opts, kind }] };
  const top = () => st.path[st.path.length - 1];
  const titleEl = h('h2'), subEl = h('div', { class: 'muted dt-sub' });
  const backBtn = h('button', { type: 'button', class: 'btn ghost icon dt-back', 'aria-label': 'Retour', onClick: () => back() }, icon('left', 20));
  const body = h('div', { class: 'body dt-body' });
  const sheet = h('div', { class: 'modal sheet dt', role: 'dialog', 'aria-modal': 'true', 'aria-label': LABEL[kind] || '' },
    h('header', null, backBtn, h('div', { class: 'dt-ttl' }, titleEl, subEl), h('button', { class: 'btn ghost icon x', type: 'button', 'aria-label': 'Fermer', onClick: () => close() }, icon('x'))), body);
  const ov = h('div', { class: 'overlay dt-ov', onMousedown: (e) => { if (e.target === ov) close(); } }, sheet);
  document.body.append(ov);
  const unsub = subscribe(() => draw());
  const onKey = (e) => {
    if (e.key !== 'Escape' || document.querySelector('.overlay:not(.dt-ov), .pop')) return;
    e.stopPropagation(); if (st.path.length > 1) back(); else close();
  };
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('hashchange', close);   // changer d'écran (retour du navigateur, lien) ferme la fiche
  function close() { unsub(); document.removeEventListener('keydown', onKey, true); window.removeEventListener('hashchange', close); ov.remove(); if (active === api) active = null; }
  const api = { close }; active = api;

  const go = (view) => { st.path.push(view); draw(true); };
  function back() { if (st.path.length > 1) { st.path.pop(); draw(true); } }
  const pickMonth = (k) => { st.from = st.to = k; draw(); };
  const ctx = { st, go, pickMonth };

  function draw(reset) {
    const keep = body.scrollTop, v = top();
    clear(body);
    const out = VIEWS[v.kind] ? VIEWS[v.kind](v, ctx) : { title: LABEL[v.kind], nodes: [] };
    titleEl.textContent = out.title; subEl.textContent = out.sub || '';
    backBtn.style.display = st.path.length > 1 ? '' : 'none';
    body.append(...out.nodes.filter(Boolean));
    body.scrollTop = reset ? 0 : keep;
  }
  draw(true);
  setTimeout(() => { const b = sheet.querySelector('.dt-back'); if (b && b.offsetParent) b.blur(); sheet.focus?.(); }, 0);
  return api;
}

// ---------- briques d'affichage ----------
export const hero = ({ label, amount, chips = [], cls: c = '' }) => h('div', { class: 'dt-hero' }, h('div', { class: 'dt-hl' }, label), h('div', { class: 'dt-ha num ' + c }, amount), chips.length ? h('div', { class: 'dt-chips' }, chips.filter(Boolean)) : null);
export const note = (...kids) => h('div', { class: 'dt-note' }, icon('info', 15), h('div', null, kids));
export const section = (t, sub) => h('div', { class: 'dt-sec' }, h('b', null, t), sub ? h('span', null, sub) : null);

// Frise des 12 derniers mois : un bouton par mois (toucher = voir ce mois)
export function strip(st, pickMonth, { value, fmt = eur, good = 'var(--flow-in)', bad = 'var(--crit)' }) {
  const end = monthOf(S.today) > st.to ? monthOf(S.today) : st.to;
  const months = lastMonths(end, 12), vals = months.map(value), max = Math.max(1e-9, ...vals.map((x) => Math.abs(x)));
  const sel = (m) => m >= st.from && m <= st.to;
  return h('div', { class: 'dt-strip', role: 'group', 'aria-label': '12 derniers mois' }, months.map((m, i) => {
    const x = vals[i];
    return h('button', { type: 'button', class: 'dt-bar' + (sel(m) ? ' on' : ''), 'aria-pressed': String(sel(m)), 'aria-label': `${monthLong(m)} : ${fmt(x)}`, title: `${monthLong(m)} : ${fmt(x)}`, onClick: () => pickMonth(m) },
      h('span', { class: 'bv' }, h('i', { style: { height: Math.max(x ? 4 : 2, Math.round((Math.abs(x) / max) * 72)) + 'px', background: x < 0 ? bad : good } })),
      h('span', { class: 'bl' }, monthShort(m).replace('.', '').slice(0, 4)), m.endsWith('-01') || i === 0 ? h('span', { class: 'by' }, m.slice(2, 4)) : null);
  }));
}

export function row({ left, sub, right, rsub, share, onClick, color, lead }) {
  const inner = [lead || (color ? h('i', { class: 'dt-dot', style: { background: color } }) : null),
    h('span', { class: 'dt-rl' }, h('b', null, left), sub ? h('small', null, sub) : null),
    h('span', { class: 'dt-rr' }, h('b', { class: 'num' }, right), rsub ? h('small', null, rsub) : null), onClick ? icon('right', 16) : null];
  const bar = share != null ? h('span', { class: 'dt-rb' }, h('i', { style: { width: Math.max(2, Math.min(100, Math.round(share * 100))) + '%', background: color || 'var(--ink)' } })) : null;
  return onClick ? h('button', { type: 'button', class: 'dt-row', onClick }, inner, bar) : h('div', { class: 'dt-row static' }, inner, bar);
}
export const opRow = (t) => h('button', { type: 'button', class: 'dt-op', onClick: () => openTxForm(t) }, txAvatar(t),
  h('span', { class: 'dt-rl' }, h('b', null, t.libelle || t.categorie), h('small', null, [fmtDate(t.date).replace(/ \d{4}$/, ''), t.categorie, t.tiers].filter(Boolean).join(' · '))), amountEl(t));

export function opsList(list, empty = 'Aucune opération') {
  const sorted = [...list].sort(byDateDesc);
  return sorted.length ? h('div', { class: 'dt-list' }, sorted.slice(0, 300).map(opRow), sorted.length > 300 ? h('div', { class: 'muted dt-more' }, `… et ${sorted.length - 300} autres (affine avec le mois)`) : null) : h('div', { class: 'dt-empty' }, empty);
}

// ---------- fiches : revenus, dépenses, investi (même structure, mailles différentes) ----------
const KIND_TEXT = {
  rev: { section: 'D’où viennent tes revenus', lead: 'Revenus', group: 'source' },
  dep: { section: 'Où part l’argent', lead: 'Dépenses', group: 'groupe' },
  inv: { section: 'Où tu as investi', lead: 'Investi', group: 'catégorie' },
};

// Détail d'une ligne du Reporting (une ou plusieurs catégories) sur une période : total, frise des mois, catégories, opérations
function catsView(v, { st, go, pickMonth }) {
  const k = v.kind, sens = k === 'rev' ? 'Revenu' : 'Dépense', set = new Set(v.cats.map(norm));
  const match = (t) => t.sens === sens && set.has(norm(t.categorie));
  const everything = persoTx().filter(match), list = inScope(st).filter(match), total = list.reduce((a, t) => a + t.montantEur, 0);
  const byCat = new Map(); for (const t of list) byCat.set(t.categorie, (byCat.get(t.categorie) || 0) + t.montantEur);
  const rows = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
  const nodes = [hero({ label: st.from === st.to ? 'Total du mois' : 'Total de la période', amount: eur(total), chips: [h('span', { class: 'muted' }, `${list.length} opération${list.length > 1 ? 's' : ''}`)] }),
    strip(st, pickMonth, { value: (m) => everything.filter((t) => monthOf(t.date) === m).reduce((a, t) => a + t.montantEur, 0), good: k === 'rev' ? 'var(--flow-in)' : k === 'inv' ? 'var(--accent-blue)' : 'var(--ink-3)' }),
    rows.length > 1 ? [section('Par catégorie'), h('div', { class: 'dt-list' }, rows.map(([c, x], i) => row({ left: c, right: eur(x), rsub: pct(total ? x / total : 0), share: total ? x / total : 0, color: PALETTE[i % PALETTE.length], onClick: () => go({ kind: k, cats: [c], title: c }) })))] : null,
    section('Opérations'), opsList(list, 'Aucune opération sur cette période')];
  return { title: v.title || v.cats[0] || LABEL[k], sub: `${LABEL[k]} · ${scopeLabel(st)}`, nodes: nodes.flat() };
}

function flowView(v, ctx) {
  if (v.cats) return catsView(v, ctx);
  const { st, go, pickMonth } = ctx;
  const k = v.kind, list = inScope(st), T = KIND_TEXT[k];
  const mine = list.filter(KINDS[k].match);
  // niveau « opérations » : un groupe/catégorie choisi ou « toutes »
  if (v.cat || v.all || (v.group && k !== 'dep')) {
    const sel = opsOf(list, k, { group: v.group, cat: v.cat, groupOf });
    const total = sel.reduce((s, t) => s + (k === 'inv' ? (t.sens === 'Dépense' ? t.montantEur : -t.montantEur) : t.montantEur), 0);
    return { title: v.cat || v.group || `Toutes les opérations`, sub: `${LABEL[k]} · ${scopeLabel(st)}`, nodes: [
      hero({ label: `${sel.length} opération${sel.length > 1 ? 's' : ''}`, amount: eur(total) }), opsList(sel)] };
  }
  const bd = breakdown(list, k, groupOf);
  // niveau « catégories d'un groupe » (dépenses)
  if (v.group) {
    const g = bd.find((x) => x.label === v.group) || { value: 0, cats: [], share: 0 };
    return { title: v.group, sub: `${LABEL[k]} · ${scopeLabel(st)}`, nodes: [
      hero({ label: `${pct(g.share)} de tes ${LABEL[k].toLowerCase()}`, amount: eur(g.value) }),
      section('Par catégorie'),
      h('div', { class: 'dt-list' }, g.cats.map((c, i) => row({ left: c.label, right: eur(c.value), rsub: pct(g.value ? c.value / g.value : 0), share: g.value ? c.value / g.value : 0, color: PALETTE[i % PALETTE.length], onClick: () => go({ kind: k, group: v.group, cat: c.label }) }))),
      row({ left: 'Toutes les opérations', sub: `${opsOf(list, k, { group: v.group, groupOf }).length} opérations`, right: '', onClick: () => go({ kind: k, group: v.group, all: true }), lead: icon('list', 18) })] };
  }
  // niveau 0
  const cmp = compareBase({ from: st.from, to: st.to }), s = sumTx(list), p = sumTx(cmp.list);
  const total = k === 'inv' ? s.inv : k === 'rev' ? s.rev : s.dep, prev = k === 'inv' ? p.inv : k === 'rev' ? p.rev : p.dep;
  const chips = [delta(total, prev, { inverse: k === 'dep' }), h('span', { class: 'muted' }, cmp.label)];
  const nodes = [hero({ label: st.from === st.to ? 'Total du mois' : 'Total de la période', amount: eur(total), chips })];
  if (k === 'dep') nodes.push(budgetBlock(st, s.dep));
  nodes.push(strip(st, pickMonth, { value: (m) => sumTx(persoTx().filter((t) => monthOf(t.date) === m))[k], good: k === 'dep' ? 'var(--ink-3)' : k === 'inv' ? 'var(--accent-blue)' : 'var(--flow-in)' }));
  nodes.push(section(T.section, `par ${T.group}`));
  nodes.push(bd.length ? h('div', { class: 'dt-list' }, bd.map((g, i) => row({ left: g.label, sub: k === 'dep' && g.cats.length > 1 ? `${g.cats.length} catégories` : null, right: eur(g.value), rsub: pct(g.share), share: g.share, color: PALETTE[i % PALETTE.length],
    onClick: () => go({ kind: k, group: g.label }) }))) : h('div', { class: 'dt-empty' }, 'Rien sur cette période'));
  nodes.push(row({ left: 'Toutes les opérations', sub: `${mine.length} opération${mine.length > 1 ? 's' : ''}`, right: '', onClick: () => go({ kind: k, all: true }), lead: icon('list', 18) }));
  nodes.push(insights(k, st, s, bd, list));
  return { title: LABEL[k], sub: scopeLabel(st), nodes };
}

function insights(k, st, s, bd, list) {
  const out = [], months = nMonths(st);
  const cur = st.from === st.to && st.from === monthOf(S.today);
  if (k === 'dep' && bd.length) {
    out.push(`Ton plus gros poste est « ${bd[0].label} » : ${pct(bd[0].share)} de tes dépenses (${eur(bd[0].value)}).`);
    const days = cur ? +S.today.slice(8, 10) : months * 30.4;
    if (s.dep > 0) out.push(`Tu dépenses en moyenne ${eur(s.dep / days)} par jour.`);
    if (cur) { const f = paceForecast(s.dep, S.today); if (f.projected != null) out.push(`À ce rythme, tu finiras le mois à environ ${eur(f.projected)}.`); }
    if (s.rev > 0) out.push(`Tes dépenses représentent ${pct(s.dep / s.rev)} de tes revenus.`);
  } else if (k === 'rev' && bd.length) {
    out.push(`Ta première source de revenus est « ${bd[0].label} » : ${pct(bd[0].share)} du total.`);
    if (bd.length > 1) out.push(`Tu as ${bd.length} sources de revenus sur la période.`);
  } else if (k === 'inv') {
    out.push(s.rev > 0 ? `Tu as investi ${eur(s.inv)}, soit ${pct(s.inv / s.rev)} de tes revenus. L’investi n’est pas une dépense : il est hors résultat.` : 'L’investi (bourse, immobilier…) n’est pas une dépense : il est hors résultat.');
  }
  return out.length ? note(out.map((t) => h('p', null, t))) : null;
}

// Budget du mois : barre de progression, reste, bouton pour le (re)définir
function budgetBlock(st, dep) {
  const n = nMonths(st), budget = (S.P.budget || 0) * n;
  if (!(budget > 0)) return h('button', { type: 'button', class: 'dt-budget empty', onClick: () => openBudgetForm() }, icon('target', 18), h('span', null, h('b', null, 'Fixe-toi un budget mensuel'), h('small', null, 'Tu seras prévenu quand tes dépenses approchent de la limite')), icon('right', 16));
  const ratio = dep / budget, level = ratio >= 1 ? 'over' : ratio >= 0.8 ? 'warn' : 'ok';
  return h('button', { type: 'button', class: 'dt-budget ' + level, onClick: () => openBudgetForm() },
    h('span', { class: 'bb-t' }, h('b', null, level === 'over' ? `Budget dépassé de ${eur(dep - budget)}` : `Il te reste ${eur(budget - dep)}`), h('small', null, `${eur(dep)} sur ${eur(budget)}${n > 1 ? ` (${n} mois)` : ''} · modifier`)),
    h('span', { class: 'bb-bar' }, h('i', { style: { width: Math.min(100, Math.round(ratio * 100)) + '%' } })));
}

export function openBudgetForm() {
  const input = h('input', { type: 'text', inputmode: 'decimal', value: S.P.budget > 0 ? String(S.P.budget) : '', placeholder: 'ex. 2500', 'aria-label': 'Budget mensuel en euros', autofocus: true });
  const save = async (val) => { if (await ops([setParam('budget_mensuel', String(val))], val > 0 ? 'Budget enregistré' : 'Budget désactivé')) m.close(); };
  const m = modal({ title: 'Budget mensuel de dépenses', width: 440,
    body: [h('p', { class: 'sec' }, 'Fixe le montant que tu veux dépenser au maximum chaque mois (hors investissements). Tu reçois une notification à 80 % puis à 100 % du budget.'), field('Budget par mois (€)', input)],
    footer: [S.P.budget > 0 ? h('button', { class: 'btn ghost danger', type: 'button', onClick: () => save(0) }, 'Désactiver') : null, h('span', { class: 'sp' }), h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Annuler'),
      h('button', { class: 'btn primary lg', type: 'button', onClick: () => { const v = parseAmount(input.value); if (!(v > 0)) return toast('Saisis un montant supérieur à 0.', 'error'); save(Math.round(v)); } }, 'Enregistrer')] });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const v = parseAmount(input.value); if (v > 0) save(Math.round(v)); } });
  return m;
}
export function openGoalForm() {
  const input = h('input', { type: 'text', inputmode: 'decimal', value: String(Math.round((S.P.objEpargne || 0.2) * 100)), 'aria-label': 'Objectif de taux d’épargne en pourcentage', autofocus: true });
  const m = modal({ title: 'Objectif d’épargne', width: 420,
    body: [h('p', { class: 'sec' }, 'Quelle part de tes revenus veux-tu mettre de côté ? Beaucoup de conseillers visent 20 %.'), field('Objectif (% des revenus)', input)],
    footer: [h('span', { class: 'sp' }), h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Annuler'),
      h('button', { class: 'btn primary lg', type: 'button', onClick: async () => { const v = parseAmount(input.value); if (!(v > 0 && v <= 100)) return toast('Saisis un pourcentage entre 1 et 100.', 'error'); if (await ops([setParam('objectif_epargne', String(v / 100))], 'Objectif enregistré')) m.close(); } }, 'Enregistrer')] });
  return m;
}

// ---------- résultat net ----------
function resView(v, { st, go, pickMonth }) {
  const list = inScope(st), s = sumTx(list), cmp = compareBase({ from: st.from, to: st.to }), p = sumTx(cmp.list), goal = S.P.objEpargne || 0.2;
  const chips = [delta(s.res, p.res), s.rate != null ? h('span', { class: 'delta ' + (s.rate >= goal ? 'good' : s.rate >= 0 ? 'flat' : 'bad') }, `Épargne ${pct(s.rate)}`) : null, h('span', { class: 'muted' }, cmp.label)];
  const nodes = [hero({ label: s.res >= 0 ? 'Tu as mis de côté' : 'Tu as dépensé en trop', amount: signed(s.res), chips, cls: cls(s.res) }),
    strip(st, pickMonth, { value: (m) => sumTx(persoTx().filter((t) => monthOf(t.date) === m)).res, good: 'var(--flow-in)' }),
    section('Comment il se calcule', 'revenus − dépenses'),
    h('div', { class: 'dt-list' },
      row({ left: 'Revenus', right: '+' + eur(s.rev), color: 'var(--flow-in)', share: s.rev ? 1 : 0, onClick: () => go({ kind: 'rev' }) }),
      row({ left: 'Dépenses', right: '−' + eur(s.dep), color: 'var(--ink-3)', share: s.rev ? Math.min(1, s.dep / s.rev) : 0, onClick: () => go({ kind: 'dep' }) }),
      row({ left: 'Résultat net', right: signed(s.res), rsub: s.rate != null ? `${pct(s.rate)} des revenus` : '' })),
    section('Hors résultat'),
    h('div', { class: 'dt-list' }, row({ left: 'Investi', sub: 'bourse, immobilier… ce n’est pas une dépense', right: eur(s.inv), onClick: () => go({ kind: 'inv' }) })),
    note(h('p', null, s.res >= 0 ? `Sur ${scopeLabel(st)}, tu as gagné ${eur(s.res)} de plus que tu n’as dépensé.` : `Sur ${scopeLabel(st)}, tu as dépensé ${eur(-s.res)} de plus que tu n’as gagné.`),
      s.rate != null ? h('p', null, s.rate >= goal ? `Ton taux d’épargne (${pct(s.rate)}) atteint ton objectif de ${pct(goal)}.` : `Pour atteindre ton objectif d’épargne de ${pct(goal)}, il faudrait ${eur(Math.max(0, goal * s.rev - s.res))} de plus.`) : null)];
  return { title: LABEL.res, sub: scopeLabel(st), nodes };
}

// ---------- moyennes et taux d'épargne ----------
function moyView(v, { st, pickMonth }) {
  const a = averages(persoTx(), S.today), goal = S.P.objEpargne || 0.2, rate = a.tauxEpargne;
  const span = a.months ? (a.partial ? `${monthLong(a.from)} (en cours)` : a.months === 1 ? monthLong(a.from) : `${a.months} mois, de ${monthLabel(a.from)} à ${monthLabel(a.to)}`) : 'pas encore de données';
  const nodes = [hero({ label: 'Taux d’épargne moyen', amount: rate != null ? pct(rate) : '—', chips: [rate != null ? h('span', { class: 'delta ' + (rate >= goal ? 'good' : rate >= 0 ? 'flat' : 'bad') }, rate >= goal ? 'Objectif atteint' : `Objectif ${pct(goal)}`) : null], cls: rate == null ? '' : rate >= goal ? 'pos' : rate < 0 ? 'neg' : '' }),
    rate != null ? h('button', { type: 'button', class: 'dt-goal', onClick: () => openGoalForm(), 'aria-label': 'Modifier l’objectif d’épargne' }, goalBar(rate, goal), h('small', null, `Repère = objectif ${pct(goal)} · modifier`)) : null,
    strip(st, pickMonth, { fmt: (x) => pct(x), value: (m) => { const s = sumTx(persoTx().filter((t) => monthOf(t.date) === m)); return s.rate == null ? 0 : s.rate; }, good: 'var(--flow-in)' }),
    section('Par mois, en moyenne'),
    h('div', { class: 'dt-list' },
      row({ left: 'Revenu moyen', right: eur(a.rev), color: 'var(--flow-in)' }), row({ left: 'Dépense moyenne', right: eur(a.dep), color: 'var(--ink-3)' }),
      row({ left: 'Épargne moyenne', sub: 'revenus − dépenses', right: signed(a.epargne), color: 'var(--accent-blue)' }),
      row({ left: 'Part investie', sub: 'investi ÷ revenus', right: a.tauxInvest != null ? pct(a.tauxInvest) : '—', color: 'var(--bourse)' })),
    note(h('p', null, 'Les moyennes portent sur les 12 derniers mois complets (le mois en cours, incomplet, fausserait le calcul).'),
      h('p', null, 'Taux d’épargne = (revenus − dépenses) ÷ revenus. Part investie = ce que tu as placé (bourse, immobilier) ÷ tes revenus : ce n’est pas une dépense.')),
    section('Ma santé financière'), healthCard()];
  return { title: 'Mes moyennes', sub: span, nodes };
}

// ---------- cashflow ----------
const jour = (d) => fmtDate(d).replace(/ \d{4}$/, '');
function cashView() {
  const rc = core.cashflowCalc(S), tg = rc.status === 'ok' ? rc.target : null, head = rc.status === 'ok'
    ? hero({ label: `Cashflow · ${fmtDate(S.today)}`, amount: eur(rc.value), chips: [tg && tg.set ? h('span', { class: 'delta ' + (tg.reached ? 'good' : 'warn') }, tg.reached ? 'Seuil atteint' : `Il manque ${eur(tg.manque)}`) : null,
      rc.bank ? h('span', { class: 'muted' }, `En banque : ${eur(rc.bank.disponible)} (relevé du ${fmtDate(rc.bank.date).replace(/ \d{4}$/, '')})`) : h('span', { class: 'muted' }, 'aucun relevé de soldes')] }) : null;
  return { title: LABEL.cash, sub: 'ce que tu devrais avoir en banque', nodes: [head, rc.status === 'ok' ? targetBlock(rc.value) : null, h('div', { class: 'flatcard' }, cashCalcCard({ onDone: () => closeDetail() }))] };
}

// ---------- cashflow cible : au seuil, ou il reste à remplir les poches ----------
export function suggestedTarget() { const a = averages(persoTx(), S.today); return a.months ? Math.round(a.dep / 50) * 50 : 0; }   // 1 mois de dépenses moyennes, arrondi à 50 €
export function targetBlock(value) {
  const tg = core.cashTarget(value, S.P.cible);
  if (!tg.set) { const sug = suggestedTarget(); return h('button', { type: 'button', class: 'dt-budget empty', onClick: () => openCibleForm() }, icon('target', 18), h('span', null, h('b', null, 'Fixe ton cashflow cible'), h('small', null, sug ? `Le seuil à garder en poche. Idée : 1 mois de dépenses, soit ${eur(sug)}` : 'Le seuil à garder en poche : tu sauras si tu y es ou s’il faut remplir tes poches')), icon('right', 16)); }
  return h('button', { type: 'button', class: 'dt-budget ' + (tg.reached ? 'ok' : value < 0 ? 'over' : 'warn'), onClick: () => openCibleForm() },
    h('span', { class: 'bb-t' }, h('b', null, tg.reached ? `Seuil atteint (+${eur(tg.gap)} au-dessus)` : `Il manque ${eur(tg.manque)} pour remplir tes poches`), h('small', null, `${eur(value)} sur ${eur(tg.cible)} de cashflow cible · modifier`)),
    h('span', { class: 'bb-bar' }, h('i', { style: { width: Math.min(100, Math.round(tg.ratio * 100)) + '%' } })));
}
export function openCibleForm() {
  const sug = suggestedTarget(), input = h('input', { type: 'text', inputmode: 'decimal', value: S.P.cible > 0 ? String(S.P.cible) : '', placeholder: sug ? `ex. ${sug}` : 'ex. 2000', 'aria-label': 'Cashflow cible en euros', autofocus: true });
  const save = async (val) => { if (await ops([setParam('cashflow_cible', String(val))], val > 0 ? 'Cible enregistrée' : 'Cible désactivée')) m.close(); };
  const avg = averages(persoTx(), S.today).dep, chips = avg > 0 ? [1, 2, 3].map((k) => h('button', { type: 'button', class: 'btn sm', onClick: () => { input.value = String(Math.round((avg * k) / 50) * 50); } }, `${k} mois de dépenses · ${eur(Math.round((avg * k) / 50) * 50)}`)) : [];
  const m = modal({ title: 'Cashflow cible', width: 460,
    body: [h('p', { class: 'sec' }, 'Quel montant veux-tu toujours garder en poche ? Tant que ton cashflow est au-dessus, tout va bien ; en dessous, il reste à remplir tes poches. Tu es aussi prévenu si une dépense prévue te fait passer dessous.'), field('Cible (€)', input), chips.length ? h('div', { class: 'row-actions', style: { flexWrap: 'wrap' } }, chips) : null],
    footer: [S.P.cible > 0 ? h('button', { class: 'btn ghost danger', type: 'button', onClick: () => save(0) }, 'Désactiver') : null, h('span', { class: 'sp' }), h('button', { class: 'btn', type: 'button', onClick: () => m.close() }, 'Annuler'),
      h('button', { class: 'btn primary lg', type: 'button', onClick: () => { const v = parseAmount(input.value); if (!(v > 0)) return toast('Saisis un montant supérieur à 0.', 'error'); save(Math.round(v)); } }, 'Enregistrer')] });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const v = parseAmount(input.value); if (v > 0) save(Math.round(v)); } });
  return m;
}

// ---------- cashflow (provision) : le cashflow en comptant les opérations à venir ----------
function provView() {
  const pv = core.cashflowProvision(S);
  if (pv.status !== 'ok') return { title: LABEL.prov, sub: 'avec tes dépenses et revenus à venir', nodes: [h('div', { class: 'dt-empty' }, 'Saisis des opérations pour calculer ta provision.')] };
  const lvl = pv.level, cible = pv.cible, fut = pv.n > 0;
  const chip = !fut ? h('span', { class: 'muted' }, 'aucune opération future saisie')
    : lvl === 'danger' ? h('span', { class: 'delta bad' }, icon('alert', 12), `Passe sous zéro le ${jour(pv.firstNeg.date)}`)
    : lvl === 'warn' ? h('span', { class: 'delta warn' }, icon('alert', 12), `Passe sous ta cible le ${jour(pv.firstBelow.date)}`)
    : h('span', { class: 'delta good' }, icon('check', 12), cible > 0 ? 'Reste au-dessus de ta cible' : 'Reste au-dessus de zéro');
  const nodes = [hero({ label: fut ? `Cashflow estimé (Provision) · après le ${jour(pv.end)}` : `Cashflow estimé (Provision) · aujourd’hui`, amount: eur(pv.value), chips: [chip], cls: pv.value < 0 ? 'neg' : '' })];
  if (fut) {
    // le verdict, en une phrase
    const ratio = cible > 0 ? Math.max(0, pv.low.solde) / cible : pv.low.solde > 0 ? 1 : 0, kind = lvl === 'danger' ? 'over' : lvl === 'warn' ? 'warn' : 'ok';
    const titre = lvl === 'danger' ? `Il te manquera ${eur(pv.besoinZero)} le ${jour(pv.firstNeg.date)}`
      : lvl === 'warn' ? `Il manquera ${eur(pv.besoin)} pour rester à ta cible`
      : cible > 0 ? `Tu peux encore dépenser ${eur(pv.marge)} sans passer sous ta cible` : `Ton cashflow ne passera pas sous zéro (point bas ${eur(pv.low.solde)})`;
    const sous = lvl === 'danger' ? `Remets au moins ${eur(pv.besoinZero)} en poche avant cette date${cible > 0 ? ` (${eur(pv.besoin)} pour rester à ta cible)` : ''}.`
      : lvl === 'warn' ? `Point bas : ${eur(pv.low.solde)} le ${jour(pv.low.date)} · cible ${eur(cible)}.`
      : cible > 0 ? `Point bas : ${eur(pv.low.solde)} le ${jour(pv.low.date)} · cible ${eur(cible)}.` : 'Fixe une cible pour être prévenu avant d’être trop juste.';
    nodes.push(h('div', { class: 'dt-budget ' + kind, role: 'status' }, h('span', { class: 'bb-t' }, h('b', null, titre), h('small', null, sous)), h('span', { class: 'bb-bar' }, h('i', { style: { width: Math.min(100, Math.round(ratio * 100)) + '%' } }))));
  } else {
    nodes.push(h('div', { class: 'dt-empty' }, 'Ajoute une dépense ou un revenu daté dans le futur (loyer, impôt, salaire, voyage…) : ta provision te dira si ton cashflow tiendra.'),
      h('button', { type: 'button', class: 'btn primary lg dt-cta', onClick: () => openTxForm({ date: addDays(S.today, 1) }) }, icon('plus', 16), 'Prévoir une opération'));
  }
  nodes.push(targetBlock(pv.base));
  if (fut) {
    const pts = [{ date: S.today, y: pv.base, label: 'Auj.', full: `Aujourd’hui (${fmtDate(S.today)})` }, ...pv.steps.map((st) => ({ date: st.date, y: st.solde, delta: st.delta, label: jour(st.date), full: fmtDate(st.date), items: st.items.map((t) => t.libelle || t.categorie) }))];
    nodes.push(section('Jour par jour', 'ton cashflow au fil des opérations prévues'), projectionChart({ points: pts, cible, low: pv.lowInFuture ? pv.low.date : '' }));
    nodes.push(section('Comment il se calcule', 'réel + opérations à venir'),
      h('div', { class: 'dt-list' }, row({ left: 'Cashflow aujourd’hui', sub: 'opérations datées jusqu’à aujourd’hui', right: eur(pv.base) }),
        row({ left: 'Opérations à venir', sub: `${pv.n} opération${pv.n > 1 ? 's' : ''} datée${pv.n > 1 ? 's' : ''} après aujourd’hui`, right: signed(pv.net), color: pv.net >= 0 ? 'var(--flow-in)' : 'var(--ink-3)' }),
        row({ left: 'Cashflow estimé (Provision)', right: eur(pv.value), rsub: `après le ${jour(pv.end)}` })));
    nodes.push(section('Prochains mouvements', 'touche une ligne pour la modifier'),
      h('div', { class: 'dt-list' }, pv.steps.slice(0, 60).map((st) => row({ left: st.items.map((t) => t.libelle || t.categorie).join(', '), sub: `${fmtDate(st.date)}${st.items.length > 1 ? ` · ${st.items.length} opérations` : ` · ${st.items[0].categorie}`}`, right: signed(st.delta), rsub: `solde ${eur(st.solde)}`,
        color: st.solde < 0 ? 'var(--crit)' : cible > 0 && st.solde < cible ? 'var(--warn)' : 'var(--flow-in)', onClick: () => openTxForm(st.items[0]) }))));
  }
  nodes.push(note(h('p', null, 'Le « Cashflow » ne compte que ce qui est déjà passé (opérations datées jusqu’à aujourd’hui). Le « Cashflow estimé (Provision) » ajoute aussi tes dépenses et revenus estimés des prochains jours : c’est ton cashflow si tout se passe comme prévu.'),
    h('p', null, 'Mets la date réelle (ou estimée) de chaque dépense ou revenu à venir : l’alerte te prévient avant que ton cashflow ne passe sous ta cible ou sous zéro.')));
  return { title: LABEL.prov, sub: 'avec tes dépenses et revenus à venir', nodes };
}

// ---------- patrimoine ----------
function patView(v, { go }) {
  const nw = netWorthParts();
  if (v.part) {
    const nodes = [];
    if (v.part === 'comptes') {
      const accs = accountsAt().sort((a, b) => b.soldeEur - a.soldeEur);
      nodes.push(hero({ label: PAT_PART.comptes, amount: eur(nw.comptes), chips: [h('span', { class: 'muted' }, `dont ${eur(nw.liquide)} disponibles`)] }),
        h('div', { class: 'dt-list' }, accs.map((x) => row({ left: x.compte, sub: `${x.dispo ? 'Disponible' : 'Bloqué / placé'} · relevé du ${fmtDate(x.date).replace(/ \d{4}$/, '')}`, right: eur(x.soldeEur), rsub: x.devise !== 'EUR' ? money(x.solde, x.devise) : '', share: nw.comptes ? x.soldeEur / nw.comptes : 0, color: x.dispo ? 'var(--flow-in)' : 'var(--ink-3)' }))),
        h('a', { class: 'btn primary lg dt-cta', href: '#/wealth', onClick: () => closeDetail() }, icon('bank', 16), 'Mettre à jour mes soldes'));
    } else if (v.part === 'bourse') {
      const pf = portfolioNow(), pos = [...pf.open].sort((a, b) => (b.value ?? b.cost) - (a.value ?? a.cost));
      nodes.push(hero({ label: PAT_PART.bourse, amount: eur(nw.bourse), chips: [pf.total.cost ? h('span', { class: 'delta ' + (pf.total.latent >= 0 ? 'good' : 'bad') }, `${signed(pf.total.latent)} de plus-value latente`) : null] }),
        pos.length ? h('div', { class: 'dt-list' }, pos.map((p) => row({ left: p.nom || p.symbole, sub: p.roi != null ? `${p.roi >= 0 ? '+' : '−'}${pct(Math.abs(p.roi), 1)} depuis l’achat` : p.symbole, right: eur(p.value ?? p.cost), share: nw.bourse ? (p.value ?? p.cost) / nw.bourse : 0, color: 'var(--bourse)' }))) : h('div', { class: 'dt-empty' }, 'Aucun titre'),
        note(h('p', null, 'La valeur de la bourse est reprise automatiquement aux cours du marché.')),
        h('a', { class: 'btn primary lg dt-cta', href: '#/bourse', onClick: () => closeDetail() }, icon('trend', 16), 'Ouvrir ma bourse'));
    } else {
      nodes.push(hero({ label: PAT_PART.immo, amount: eur(nw.immo), chips: [h('span', { class: 'muted' }, 'valeur estimée − dettes + trésorerie, × ta part')] }),
        nw.immoList.length ? h('div', { class: 'dt-list' }, nw.immoList.map((p) => row({ left: p.nom, sub: `ta part : ${Math.round(p.part * 100)} %`, right: eur(p.mineEur), share: nw.immo ? p.mineEur / nw.immo : 0, color: 'var(--immo)' }))) : h('div', { class: 'dt-empty' }, 'Aucun bien'));
    }
    return { title: PAT_PART[v.part], sub: 'Patrimoine total', nodes };
  }
  const parts = [{ key: 'comptes', label: PAT_PART.comptes, value: nw.comptes, color: 'var(--accent-blue)' }, { key: 'bourse', label: PAT_PART.bourse, value: nw.bourse, color: 'var(--bourse)' }, { key: 'immo', label: PAT_PART.immo, value: nw.immo, color: 'var(--immo)' }].filter((x) => x.value > 0 || x.key === 'comptes');
  const dates = [...new Set(S.data.snapshots.map((x) => x.date))].sort(), last = dates[dates.length - 1], prev = dates[dates.length - 2];
  const dv = prev ? nw.global - (comptesAt(prev) + valueAt(prev) + nw.immo) : null;
  const items = parts.map((x) => ({ label: x.label, value: x.value, color: x.color }));
  const pts = dates.map((d) => ({ t: new Date(d).getTime(), y: comptesAt(d) + valueAt(d) + nw.immo, label: fmtDate(d).replace(/^\d+ /, ''), full: fmtDate(d) }));
  if (last && S.today > last) pts.push({ t: new Date(S.today).getTime(), y: nw.global, label: 'Aujourd’hui', full: `Aujourd’hui (${fmtDate(S.today)})` });
  const nodes = [hero({ label: 'Aujourd’hui', amount: eur(nw.global), chips: dv != null ? [h('span', { class: 'delta ' + (dv >= 0 ? 'good' : 'bad') }, icon(dv >= 0 ? 'up' : 'down', 12), `${signed(dv)} depuis le ${fmtDate(prev).replace(/ \d{4}$/, '')}`)] : [] }),
    section('Répartition', 'touche une ligne pour voir le détail'),
    h('div', { class: 'dt-alloc' }, donut(items, { size: 150, center: '' }),
      h('div', { class: 'dt-list' }, parts.map((x) => row({ left: x.label, right: eur(x.value), rsub: pct(nw.global ? x.value / nw.global : 0), share: nw.global ? x.value / nw.global : 0, color: x.color, onClick: () => go({ kind: 'pat', part: x.key }) })))),
    pts.length > 1 ? [section('Évolution'), lineChart({ points: pts })] : null,
    note(h('p', null, 'Patrimoine total = soldes de tes comptes (dernier relevé) + valeur de ta bourse (cours du jour) + ta part de l’immobilier.'), last ? h('p', null, `Dernier relevé de soldes : ${fmtDate(last)}.`) : h('p', null, 'Fais un relevé de soldes pour suivre tes comptes.')),
    section('Où je me situe'), compareCard() || h('div', { class: 'dt-empty' }, 'Disponible dès que tu as des revenus et un patrimoine renseignés.')];
  return { title: LABEL.pat, sub: 'comptes + bourse + immobilier', nodes: nodes.flat() };
}

export const VIEWS = { rev: flowView, dep: flowView, inv: flowView, res: resView, moy: moyView, cash: cashView, prov: provView, pat: patView };
