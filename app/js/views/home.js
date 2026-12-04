// Accueil de l'application « Finance » : ce qu'il faut regarder en arrivant, en tuiles. Aucun texte d'analyse ici :
// un clic sur une tuile ouvre sa fiche de détail (views/detail.js). Les boutons se limitent au « + » (barre d'onglets / menu).
import { h, icon, eur, pct, monthLong, monthShort, fmtDate, addMonths } from '../util.js';
import { S } from '../state.js';
import { txs, byDateDesc } from '../calc.js';
import * as core from '../core.js';
import { spark, seriesChart } from '../charts.js';
import { modal, empty } from '../ui.js';
import { openTxForm } from '../txform.js';
import { swipeTxRow } from '../swipe.js';
import { txAvatar, amountEl, delta, goalBar } from './common.js';
import { netWorthParts, ensureQuotes, comptesAt, valueAt, portfolioNow } from '../market.js';
import { sumTx, monthlySeries, lastMonths, averages, monthOf } from '../home-calc.js';
import { openDetail, compareBase } from './detail.js';
import { computeAlerts, badge as dashBadge } from './dashboard.js';

export const advLabel = () => '';
export const badge = () => dashBadge();
export function meta() {
  const hr = new Date().getHours();
  return { title: `${hr < 18 ? 'Bonjour' : 'Bonsoir'}${S.P.nom ? ' ' + S.P.nom : ''}`, sub: 'Ce qu’il faut regarder aujourd’hui', activity: false, immoToggle: false };
}

// Revenus, dépenses, moyennes, graphique, dernières opérations : les vrais chiffres seulement (opérations datées jusqu'à aujourd'hui) ; le futur est dans « Cashflow estimé (Provision) »
const persoTx = () => S.data.tx.filter((t) => t.activite === 'Perso' && t.date <= S.today);
const sg = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${eur(Math.abs(v))}`;

// Une tuile = un bouton : libellé, gros chiffre, une ligne d'état, éventuellement une mini-courbe
export function tile({ id, label, value, sub, extra, size = '', tone = '', onClick }) {
  return h('button', { type: 'button', class: `card kt ${size} ${tone}`, 'data-kpi': id, 'aria-label': `${label} : ${typeof value === 'string' ? value : ''}. Voir le détail`, onClick },
    h('span', { class: 'kt-h' }, h('span', { class: 'kt-l' }, label), icon('right', 14)),
    h('b', { class: 'kt-v num' }, value), sub ? h('span', { class: 'kt-s' }, sub) : null, extra || null);
}
export const chip = (kind, text, ic) => h('span', { class: 'delta ' + kind }, ic ? icon(ic, 12) : null, text);

function patrimoineTile() {
  const nw = netWorthParts();
  const dates = [...new Set(S.data.snapshots.map((x) => x.date))].sort(), prev = dates[dates.length - 2];
  const dv = prev ? nw.global - (comptesAt(prev) + valueAt(prev) + nw.immo) : null;
  const tot = nw.comptes + nw.bourse + nw.immo || 1;
  const bar = h('span', { class: 'kt-split', 'aria-hidden': 'true' }, [['comptes', nw.comptes, 'var(--accent-blue)'], ['bourse', nw.bourse, 'var(--bourse)'], ['immo', nw.immo, 'var(--immo)']].filter((x) => x[1] > 0).map((x) => h('i', { style: { flex: String(Math.max(0.02, x[1] / tot)), background: x[2] } })));
  return tile({ id: 'pat', label: 'Patrimoine total', size: 'big', value: eur(nw.global), onClick: () => openDetail('pat'),
    sub: dv != null ? [chip(dv >= 0 ? 'good' : 'bad', sg(dv), dv >= 0 ? 'up' : 'down'), h('span', { class: 'muted' }, `depuis le ${fmtDate(prev).replace(/ \d{4}$/, '')}`)] : h('span', { class: 'muted' }, 'comptes + bourse + immobilier'), extra: bar });
}
function cashTile() {
  const rc = core.cashflowCalc(S);
  if (rc.status !== 'ok') return tile({ id: 'cash', label: 'Cashflow', size: 'big', value: '—', sub: h('span', { class: 'muted' }, 'Saisis tes opérations pour l’activer'), onClick: () => openDetail('cash') });
  const tg = rc.target;
  return tile({ id: 'cash', label: 'Cashflow', size: 'big', value: eur(rc.value), onClick: () => openDetail('cash'),
    sub: [tg.set ? chip(tg.reached ? 'good' : 'warn', tg.reached ? 'Seuil atteint' : `Manque ${eur(tg.manque)}`, tg.reached ? 'check' : 'alert') : null,
      h('span', { class: 'muted' }, rc.bank ? `En banque : ${eur(rc.bank.disponible)} · relevé du ${fmtDate(rc.bank.date).replace(/ \d{4}$/, '')}` : 'Aucun relevé de soldes')] });
}
// Cashflow estimé (Provision) : le cashflow en comptant aussi les opérations à venir ; dit si l'argent suffira (point bas vs cible)
function provTile() {
  const pv = core.cashflowProvision(S);
  if (pv.status !== 'ok') return null;
  const jr = (d) => fmtDate(d).replace(/ \d{4}$/, ''), cible = pv.cible;
  if (!pv.n) return tile({ id: 'prov', label: 'Cashflow estimé (Provision)', size: 'big wide', value: eur(pv.value), onClick: () => openDetail('prov'), sub: h('span', { class: 'muted' }, 'Ajoute tes dépenses et revenus à venir pour voir si ça tiendra') });
  const bad = pv.level === 'danger', warn = pv.level === 'warn', ratio = cible > 0 ? Math.max(0, pv.low.solde) / cible : null;
  const status = bad ? chip('bad', `Sous zéro le ${jr(pv.firstNeg.date)}`, 'alert') : warn ? chip('warn', `Sous ta cible le ${jr(pv.firstBelow.date)}`, 'alert') : chip('good', cible > 0 ? `Marge ${eur(pv.marge)}` : 'Ça tient', 'check');
  const bar = ratio != null ? h('span', { class: `kt-prog ${bad ? 'over' : warn ? 'warn' : 'ok'}`, 'aria-hidden': 'true' }, h('i', { style: { width: Math.min(100, Math.round(ratio * 100)) + '%' } })) : null;
  return tile({ id: 'prov', label: 'Cashflow estimé (Provision)', size: 'big wide', tone: bad ? 'danger' : warn ? 'warn' : '', value: eur(pv.value), onClick: () => openDetail('prov'), extra: bar,
    sub: [status, h('span', { class: 'muted' }, `point bas ${eur(pv.low.solde)}${pv.lowInFuture ? ` le ${jr(pv.low.date)}` : ''} · ${pv.n} opération${pv.n > 1 ? 's' : ''} à venir`)] });
}

function monthTiles(list) {
  const s = sumTx(list), cmp = compareBase(S.period), p = sumTx(cmp.list), vs = h('span', { class: 'muted' }, cmp.short);
  const six = monthlySeries(persoTx(), lastMonths(S.period.to, 6));
  const budget = S.P.budget > 0 ? S.P.budget * monthsIn() : 0;   // budget mensuel × nombre de mois de la période
  const depSub = budget > 0 ? [h('span', { class: `kt-prog ${s.dep >= budget ? 'over' : s.dep >= budget * 0.8 ? 'warn' : 'ok'}`, 'aria-hidden': 'true' }, h('i', { style: { width: Math.min(100, Math.round((s.dep / budget) * 100)) + '%' } })),
    h('span', { class: 'muted' }, s.dep >= budget ? `Budget dépassé de ${eur(s.dep - budget)}` : `Reste ${eur(budget - s.dep)} sur ${eur(budget)}`)] : [delta(s.dep, p.dep, { inverse: true }), vs];
  return [
    tile({ id: 'rev', label: 'Revenus', value: eur(s.rev), sub: [delta(s.rev, p.rev), vs], extra: spark(six.map((x) => x.rev)), onClick: () => openDetail('rev') }),
    tile({ id: 'dep', label: 'Dépenses', value: eur(s.dep), sub: depSub, extra: budget > 0 ? null : spark(six.map((x) => x.dep), { color: 'var(--ink-3)' }), onClick: () => openDetail('dep') }),
    tile({ id: 'res', label: 'Résultat net', value: h('span', { class: s.res >= 0 ? 'pos' : 'neg' }, sg(s.res)), sub: [s.rate != null ? chip(s.rate >= (S.P.objEpargne || 0.2) ? 'good' : s.rate >= 0 ? 'flat' : 'bad', `épargne ${pct(s.rate)}`) : null, h('span', { class: 'muted kt-aux' }, delta(s.res, p.res))], extra: spark(six.map((x) => x.res), { color: 'var(--accent-blue)' }), onClick: () => openDetail('res') }),
    tile({ id: 'inv', label: 'Investi', value: eur(s.inv), sub: s.rev > 0 && s.inv ? h('span', { class: 'muted' }, `${pct(s.inv / s.rev)} de tes revenus`) : h('span', { class: 'muted' }, 'hors résultat'), onClick: () => openDetail('inv') }),
  ];
}
const monthsIn = () => { let n = 0; for (let m = S.period.from; m <= S.period.to; m = addMonths(m, 1)) n++; return n; };

// Moyennes sur 12 mois complets : revenu, dépense, épargne, taux d'épargne vs objectif, part investie
function averagesCard() {
  const a = averages(persoTx(), S.today), goal = S.P.objEpargne || 0.2, r = a.tauxEpargne;
  if (!a.months) return null;
  const mini = (label, value, tone = '') => h('div', { class: 'mo-i' }, h('small', null, label), h('b', { class: 'num ' + tone }, value));
  return h('button', { type: 'button', class: 'card mo', 'data-kpi': 'moy', 'aria-label': 'Mes moyennes. Voir le détail', onClick: () => openDetail('moy') },
    h('span', { class: 'mo-h' }, h('b', null, 'Mes moyennes'), h('small', null, a.partial ? 'mois en cours' : `${a.months} dernier${a.months > 1 ? 's' : ''} mois`), icon('right', 14)),
    h('div', { class: 'mo-rate' }, h('div', null, h('small', null, 'Taux d’épargne'), h('b', { class: 'num ' + (r == null ? '' : r >= goal ? 'pos' : r < 0 ? 'neg' : '') }, r != null ? pct(r) : '—')), h('small', { class: 'mo-obj' }, r != null && r >= goal ? [icon('check', 13), `objectif ${pct(goal)} atteint`] : `objectif ${pct(goal)}`)),
    goalBar(r, goal),
    h('div', { class: 'mo-grid' }, mini('Revenu moyen', eur(a.rev)), mini('Dépense moyenne', eur(a.dep)), mini('Épargne moyenne', sg(a.epargne), a.epargne < 0 ? 'neg' : ''), mini('Part investie', a.tauxInvest != null ? pct(a.tauxInvest) : '—')));
}

// Un seul graphique, 12 mois, barres ou courbes (réglage dans Paramètres) ; toucher un mois ouvre son détail
function chartCard() {
  const months = lastMonths(S.period.to > monthOf(S.today) ? S.period.to : monthOf(S.today), 12), ser = monthlySeries(persoTx(), months);
  const labels = months.map((m, i) => ({ key: m, label: monthShort(m), sub: i === 0 || m.endsWith('-01') ? m.slice(0, 4) : '', full: monthLong(m) }));
  const type = S.chartType === 'line' ? 'line' : 'bar';
  return h('div', { class: 'card hc' }, h('header', null, h('h2', null, 'Revenus et dépenses'), h('span', { class: 'sub' }, '12 mois · touche un mois pour le détail')),
    seriesChart({ labels, type, height: 300, title: 'Revenus et dépenses sur 12 mois', onPick: (i) => openDetail('res', { from: months[i], to: months[i] }), series: [
      { name: 'Revenus', color: 'var(--flow-in)', values: ser.map((x) => x.rev) }, { name: 'Dépenses', color: 'var(--flow-out)', values: ser.map((x) => x.dep) }] }));
}

function recentCard(list) {
  const recent = [...persoTx()].sort(byDateDesc).slice(0, 5);
  return h('div', { class: 'card hr' }, h('header', null, h('h2', null, 'Dernières opérations'), h('div', { class: 'right' }, h('a', { class: 'btn sm ghost', href: '#/ops' }, 'Tout voir', icon('right', 14)))),
    recent.length ? h('table', { class: 'tbl txlist' }, h('tbody', null, recent.map((t) => swipeTxRow(h('tr', { class: 'click' + (t._pending ? ' pending' : ''), onClick: () => openTxForm(t) },
      h('td', { class: 'c-lib' }, h('span', { class: 'lib' }, txAvatar(t), h('span', { class: 'txt' }, t.libelle, h('small', null, [fmtDate(t.date).replace(/ \d{4}$/, ''), t.categorie].filter(Boolean).join(' · '))))),
      h('td', { class: 'r c-amt' }, amountEl(t))), t)))) : empty('Rien à afficher', 'Ajoute ta première opération avec le bouton +.'));
}

// « À faire » : un seul bandeau, seulement s'il y a quelque chose ; le détail s'ouvre au clic
function todoBand() {
  const alerts = computeAlerts();
  if (!alerts.length) return null;
  const worst = alerts.some((a) => a.kind === 'bad') ? 'bad' : alerts.some((a) => a.kind === 'warn') ? 'warn' : 'info';
  const first = alerts[0];
  return h('button', { type: 'button', class: 'todoband ' + worst, 'data-kpi': 'todo', onClick: () => openTodo(alerts) },
    h('span', { class: 'tb-ic' }, icon(worst === 'info' ? 'info' : 'alert', 18)),
    h('span', { class: 'tb-t' }, h('b', null, alerts.length === 1 ? first.title : `${alerts.length} points à voir`), alerts.length === 1 ? (first.sub ? h('small', null, first.sub) : null) : h('small', null, first.title)), icon('right', 16));
}
function openTodo(alerts) {
  const m = modal({ title: 'À faire', width: 560, body: h('div', { class: 'alerts' }, alerts.map((a) => h('div', { class: 'alert ' + a.kind }, h('div', { class: 'ic' }, icon(a.ic || 'info', 17)), h('div', { class: 'tx' }, a.title, a.sub ? h('small', null, a.sub) : null),
    a.label ? h('button', { class: 'btn sm', type: 'button', onClick: async () => { m.close(); if (a.act) await a.act(); else if (a.detail) openDetail(a.detail); else if (a.go) location.hash = a.go; } }, a.label) : null))) });
}

function importBar() {
  const n = (S.data.import_lignes || []).filter((l) => l.statut === 'attente').length;
  return h('a', { class: 'impbar', href: '#/imports', 'data-kpi': 'import' }, icon('inbox', 20), h('span', null, h('b', null, n ? `${n} opération${n > 1 ? 's' : ''} à valider` : 'Importer un relevé'), h('small', null, n ? 'Importées depuis ton relevé bancaire' : 'Fichier CSV ou PDF de ta banque')), icon('right', 16));
}

function welcome() {
  return h('div', { class: 'card welcome' }, h('div', { class: 'wl-ic' }, icon('wallet', 28)), h('h2', null, 'Bienvenue'), h('p', null, 'Ajoute ta première opération, ou importe le relevé de ta banque : tout se calcule tout seul.'),
    h('div', { class: 'wl-act' }, h('button', { class: 'btn primary lg', type: 'button', onClick: () => openTxForm() }, icon('plus', 16), 'Ajouter une opération'), h('a', { class: 'btn lg', href: '#/imports' }, icon('inbox', 16), 'Importer un relevé')));
}

// Bourse : valeur du portefeuille et plus-value latente ; un clic ouvre la page Bourse dédiée (ordres, positions, analyses)
function bourseTile() {
  const pf = portfolioNow(), t = pf.total;
  if (!pf.open.length) return h('a', { class: 'card kt wide empty', href: '#/bourse', 'data-kpi': 'bourse' }, h('span', { class: 'kt-h' }, h('span', { class: 'kt-l' }, 'Bourse'), icon('right', 14)), h('span', { class: 'kt-s muted' }, 'Ajoute tes titres pour suivre ton portefeuille'));
  const pctTxt = t.cost ? ` (${t.latent >= 0 ? '+' : '−'}${pct(Math.abs(t.latent / t.cost), 1)})` : '';
  return h('a', { class: 'card kt wide', href: '#/bourse', 'data-kpi': 'bourse', 'aria-label': `Bourse : ${eur(t.value)}. Ouvrir la page Bourse` },
    h('span', { class: 'kt-h' }, h('span', { class: 'kt-l' }, 'Bourse'), icon('right', 14)),
    h('b', { class: 'kt-v num' }, eur(t.value)),
    h('span', { class: 'kt-s' }, chip(t.latent >= 0 ? 'good' : 'bad', `${sg(t.latent)}${pctTxt}`, t.latent >= 0 ? 'up' : 'down'), h('span', { class: 'muted' }, `plus-value latente · ${pf.open.length} ligne${pf.open.length > 1 ? 's' : ''}`)));
}

export function render() {
  ensureQuotes();
  if (!persoTx().length && !S.data.snapshots.length) return [welcome()];
  const list = txs({ activity: 'Perso', real: true });
  return [todoBand(), h('div', { class: 'home-top' }, patrimoineTile(), cashTile(), provTile()), h('div', { class: 'home-kpis' }, monthTiles(list)), bourseTile(), averagesCard(), h('div', { class: 'row2e home-bot' }, chartCard(), recentCard(list)), importBar()];
}
