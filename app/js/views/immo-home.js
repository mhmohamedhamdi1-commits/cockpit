// Accueil de « Finance Immo » : le point de vue d'un INVESTISSEUR. En arrivant : ce que vaut mon immobilier, ce qu'il me rapporte
// (cash-flow, rendement, ROI sur mes apports), si les locataires paient et si les lots sont loués. Chaque chiffre est une tuile ;
// un clic ouvre sa fiche (calcul expliqué, détail par lot / catégorie, actions). Gestion complète des lots, locataires, associés : écran « Loyers & locataires ».
// Tout est en dirhams (≈ euros en petit) ; « Ma part » / « Total 100 % » se choisit en haut.
import { h, icon, eur, mad, pct, num0, monthLong, monthShort, monthsBetween, addMonths, fmtDate, sum } from '../util.js';
import { S, todayMonth, savePrefs, emit, isMine, projetsVisibles, partOf } from '../state.js';
import { rentCell, tenancyFor } from '../calc.js';
import { occupancy, projectInsights, partnerBalances, capitalRecovery } from '../immo-calc.js';
import { assocOpts } from '../state.js';
import { immoParts } from '../market.js';
import { flows, ratios, monthly, levelRend, levelOcc, levelLtv, levelDscr } from '../immo-kpi.js';
import { seriesChart } from '../charts.js';
import { modal, empty } from '../ui.js';
import { goalBar } from './common.js';
import { tile, chip } from './home.js';
import { openDetail, closeDetail, VIEWS, LABEL, hero, note, section, row, strip, opsList, scopeLabel } from './detail.js';
import { curProjet, inScope, lateOf, quickSend, openMessage, openCollect, openCollectAll, openCellDetails, openTenantForm, openProjet, associatesCard, capitalCard } from './immo.js';

export const advLabel = () => '';
// Intégré au Bureau (gestion locative) : le sélecteur de projet est alors affiché par le Bureau
export const EMB = { on: false };
export const badge = () => 0;
export function meta() {
  const p = curProjet();
  return { title: p ? p.nom : 'Mon immobilier', sub: 'Ce qu’il vaut, ce qu’il rapporte', immoToggle: true, activity: false };
}

// ---------- périmètre et poids ----------
const wOf = (pid) => (S.immoView === 'full' ? 1 : partOf(pid));
const toMad = (t) => (t.devise === 'MAD' ? t.montant : t.montantEur / S.P.taux);
const lotsOf = () => S.lots.filter((l) => inScope(l.projetId));
const txOf = () => S.data.tx.filter((t) => t.activite === 'Immobilier' && inScope(t.projetId));
const sg = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${mad(Math.abs(v))}`;
const approx = (v) => `≈ ${eur(v * S.P.taux)}`;
const ST = { paid: 'Payé', part: 'Partiel', late: 'Impayé', due: 'À encaisser', vac: 'Vacant', fut: '—' };
const STK = { paid: 'good', part: 'warn', late: 'bad', due: 'warn', vac: 'flat', fut: 'flat' };
const shortLot = (l) => l.replace(/^\d+\.\s*/, '');
const lotCode = (l, code = '') => (l.match(/^(\d+)\./) || [, code || ''])[1];

// Tout ce que l'accueil et les fiches affichent, calculé en une fois pour une période
function model(from = S.period.from, to = S.period.to) {
  const cur = todayMonth(), lots = lotsOf(), tx = txOf(), W = (t) => wOf(t.projetId);
  const f = flows(tx, { w: W, mad: toMad, cur });
  const parts = immoParts().filter((p) => inScope(p.id));
  const valeur = sum(parts, (p) => p.valeurMad * wOf(p.id)), estimee = parts.some((p) => p.estimee);
  const r = ratios(f, { valeur, estimee });
  const months = monthsBetween(from, to).filter((m) => m <= cur);
  let paid = 0, expected = 0;
  const perLot = lots.map((l) => {
    let p = 0, e = 0; const k = wOf(l.projetId);
    for (const m of months) { const c = rentCell(l.nom, m); p += c.paid * k; e += c.expected * k; }
    paid += p; expected += e;
    return { lot: l, paid: p, expected: e, now: rentCell(l.nom, cur) };
  });
  const per = monthly(tx, { w: W, mad: toMad }, months);
  const period = { revC: sum(per, (x) => x.revC), loyers: sum(per, (x) => x.loyers), charges: sum(per, (x) => x.charges), remb: sum(per, (x) => x.remb), cash: sum(per, (x) => x.cash) };
  const occP = occupancy(S, lots, from, to);
  const loues = perLot.filter((x) => x.now.tenant).length;
  const late = S.data.tenants.filter((t) => isMine(t) && inScope(t.projetId || (S.lots.find((l) => l.nom === t.lot) || {}).projetId) && (!t.sortie || t.sortie >= S.today)).map((t) => ({ t, u: lateOf(t) })).filter((x) => x.u.length);
  return { cur, lots, tx, W, f, r, parts, valeur, months, paid, expected, perLot, per, period, occP, loues, late, lateTotal: sum(late, (x) => sum(x.u, (y) => y.amount)) };
}
const series12 = (end, tx) => { const e = end > todayMonth() ? end : todayMonth(); const months = Array.from({ length: 12 }, (_, i) => addMonths(e, i - 11)); return { months, per: monthly(tx, { w: (t) => wOf(t.projetId), mad: toMad }, months) }; };

// ---------- l'accueil ----------
export function render() {
  const lots = lotsOf(), list = projetsVisibles();
  if (!list.length && !S.data.tx.some((t) => t.activite === 'Immobilier')) {
    return [h('div', { class: 'card welcome' }, h('div', { class: 'wl-ic' }, icon('building', 28)), h('h2', null, 'Bienvenue'), h('p', null, 'Crée ton premier projet (ex. « Résidence Exemple »), ajoute ses lots et ses locataires : le rendement, le cash-flow et le ROI se calculent tout seuls.'),
      h('div', { class: 'wl-act' }, h('a', { class: 'btn primary lg', href: '#/biens' }, icon('plus', 16), 'Créer mon premier projet')))];
  }
  const m = model(), { r, f } = m, cur = m.cur;
  const chips = list.length > 1 && !EMB.on ? h('div', { class: 'pbar ih-chips' }, [{ id: '', nom: 'Tous les projets' }, ...list].map((p) => h('button', { type: 'button', class: 'pchip' + ((S.immoProjet || '') === p.id ? ' on' : ''), onClick: () => { S.immoProjet = p.id; savePrefs(); emit(); } }, p.nom))) : null;

  // bandeau : loyers à récupérer (le plus important pour un bailleur)
  const band = m.late.length ? h('button', { type: 'button', class: 'todoband bad', 'data-kpi': 'iimp', onClick: () => openDetail('iimp') }, h('span', { class: 'tb-ic' }, icon('alert', 18)),
    h('span', { class: 'tb-t' }, h('b', null, `${m.late.length} locataire${m.late.length > 1 ? 's' : ''} en retard · ${mad(m.lateTotal)}`), h('small', null, m.late.slice(0, 3).map((x) => x.t.nom).join(', '))), icon('right', 16)) : null;

  const patTile = tile({ id: 'ipat', label: 'Valeur nette de mon immobilier', size: 'big', value: mad(r.equity), onClick: () => openDetail('ipat'),
    sub: [chip(r.plusValue == null ? 'flat' : r.plusValue >= 0 ? 'good' : 'bad', r.plusValue == null ? 'valeur = coût (à estimer)' : `${sg(r.plusValue)} de plus-value`), h('span', { class: 'muted' }, approx(r.equity))] });
  const avgMonth = f.cash12 / 12;
  const cashTile = tile({ id: 'icash', label: 'Cash-flow', size: 'big', value: h('span', { class: m.period.cash >= 0 ? 'pos' : 'neg' }, sg(m.period.cash)), onClick: () => openDetail('icash'),
    sub: [chip(avgMonth >= 0 ? 'good' : 'bad', `${sg(avgMonth)} / mois`), h('span', { class: 'muted' }, 'moyenne 12 mois')] });
  const collected = m.expected > 0 ? m.paid / m.expected : null;
  const loyTile = tile({ id: 'iloy', label: 'Loyers encaissés', value: mad(m.paid), onClick: () => openDetail('iloy'),
    sub: m.expected > 0 ? [h('span', { class: `kt-prog ${collected >= 0.98 ? 'ok' : collected >= 0.8 ? 'warn' : 'over'}`, 'aria-hidden': 'true' }, h('i', { style: { width: Math.min(100, Math.round(collected * 100)) + '%' } })), h('span', { class: 'muted' }, `sur ${mad(m.expected)} attendus`)] : h('span', { class: 'muted' }, 'aucun loyer attendu') });
  const rendTile = tile({ id: 'irend', label: 'Rendement net', value: r.rendNet == null ? '—' : pct(r.rendNet, 1), onClick: () => openDetail('irend'),
    sub: r.rendBrut == null ? h('span', { class: 'muted' }, 'ajoute le coût du bien') : [chip(levelRend(r.rendNet), `brut ${pct(r.rendBrut, 1)}`), h('span', { class: 'muted' }, '12 mois')] });
  const roiTile = tile({ id: 'iroi', label: 'ROI sur mes apports', value: r.roiFP == null ? '—' : h('span', { class: r.roiFP >= 0 ? 'pos' : 'neg' }, `${r.roiFP > 0 ? '+' : ''}${pct(r.roiFP, 1)}`), onClick: () => openDetail('iroi'),
    sub: r.gainFP == null ? h('span', { class: 'muted' }, 'saisis tes apports en capital') : [h('span', { class: 'muted' }, `gain ${sg(r.gainFP)}`)] });
  const occTile = tile({ id: 'iocc', label: 'Occupation', value: m.occP.rate == null ? '—' : pct(m.occP.rate, 1), onClick: () => openDetail('iocc'),
    sub: [chip(levelOcc(m.occP.rate), `${m.loues} / ${m.lots.length} loués`), m.occP.vacancyLoss > 0 ? h('span', { class: 'muted' }, `vacance ${mad(m.occP.vacancyLoss)}`) : null] });

  const mini = (label, value, tone = '') => h('div', { class: 'mo-i' }, h('small', null, label), h('b', { class: 'num ' + tone }, value));
  const measures = h('button', { type: 'button', class: 'card mo', 'data-kpi': 'imes', 'aria-label': 'Mes mesures clés. Voir le détail', onClick: () => openDetail('imes') },
    h('span', { class: 'mo-h' }, h('b', null, 'Mes mesures clés'), h('small', null, '12 derniers mois'), icon('right', 14)),
    h('div', { class: 'mo-rate' }, h('div', null, h('small', null, 'Rendement brut'), h('b', { class: 'num' }, r.rendBrut == null ? '—' : pct(r.rendBrut, 1))), h('small', { class: 'mo-obj' }, r.rendNet != null && r.rendNet >= 0.06 ? [icon('check', 13), 'net ≥ 6 % (bon niveau)'] : 'repère : 6 % net')),
    goalBar(r.rendNet, 0.06),
    h('div', { class: 'mo-grid' }, mini('Cash-on-cash', r.cashOnCash == null ? '—' : pct(r.cashOnCash, 1), r.cashOnCash != null && r.cashOnCash < 0 ? 'neg' : ''),
      mini('Retour sur capital', r.paybackYears == null ? '—' : r.paybackYears === 0 ? 'Fait' : `${r.paybackYears.toFixed(1).replace('.', ',')} ans`),
      mini('Endettement', r.ltv == null ? '—' : pct(r.ltv, 0)), mini('Charges ÷ loyers', r.chargeRatio == null ? '—' : pct(r.chargeRatio, 0))));

  const { months, per } = series12(S.period.to, m.tx);
  const labels = months.map((k, i) => ({ key: k, label: monthShort(k), sub: i === 0 || k.endsWith('-01') ? k.slice(0, 4) : '', full: monthLong(k) }));
  const chart = h('div', { class: 'card hc' }, h('header', null, h('h2', null, 'Loyers et charges'), h('span', { class: 'sub' }, '12 mois · touche un mois pour le détail')),
    seriesChart({ labels, type: S.chartType === 'line' ? 'line' : 'bar', height: 280, fmt: mad, title: 'Loyers et charges sur 12 mois', onPick: (i) => openDetail('icash', { from: months[i], to: months[i] }),
      series: [{ name: 'Revenus', color: 'var(--flow-in)', values: per.map((x) => x.revC) }, { name: 'Charges + prêt', color: 'var(--flow-out)', values: per.map((x) => x.charges + x.remb) }] }));

  const lotsCard = h('div', { class: 'card ih-lots' }, h('header', null, h('h2', null, 'Mes lots'), h('span', { class: 'sub' }, `${m.loues} loué${m.loues > 1 ? 's' : ''} sur ${m.lots.length}`)),
    m.lots.length ? h('div', { class: 'dt-list' }, m.perLot.map(({ lot: l, now }) => h('button', { type: 'button', class: 'dt-row', 'data-lot': l.nom, onClick: () => openDetail('ilot', { lot: l.nom }) },
      h('span', { class: 'dt-rl' }, h('b', null, `${lotCode(l.nom, l.code)} · ${shortLot(l.nom)}`), h('small', null, now.tenant ? now.tenant.nom : 'Vacant')),
      h('span', { class: 'dt-rr' }, h('b', { class: 'num' }, mad(now.tenant ? now.tenant.loyer : l.loyer || 0)), chip(STK[now.status], ST[now.status])), icon('right', 16))))
      : empty('Aucun lot', 'Ajoute les lots de ton projet dans « Loyers & locataires ».'));
  const manage = h('a', { class: 'impbar', href: '#/finances', 'data-kpi': 'iloyers' }, icon('key', 20), h('span', null, h('b', null, 'Échéances & encaissements'), h('small', null, 'Encaisser, quittances, relances : la gestion complète')), icon('right', 16));
  return [chips, band, h('div', { class: 'home-top ih-top' }, patTile, cashTile), h('div', { class: 'home-kpis' }, loyTile, rendTile, roiTile, occTile), measures, chart, lotsCard, manage].filter(Boolean);
}

// ---------- fiches de détail (enregistrées dans detail.js) ----------
const scopeNote = () => (S.immoView === 'full' ? 'Total (100 %)' : 'Ma part');
const stripOf = (st, pickMonth, value, good) => strip(st, pickMonth, { value, fmt: mad, good });
const catRows = (tx, st, go, kind) => {
  const by = new Map(); let tot = 0;
  for (const t of tx) { if (!(t.nature === 'Courant' && t.sens === 'Dépense') || t.date.slice(0, 7) < st.from || t.date.slice(0, 7) > st.to) continue; const x = toMad(t) * wOf(t.projetId); by.set(t.categorie, (by.get(t.categorie) || 0) + x); tot += x; }
  return [...by.entries()].sort((a, b) => b[1] - a[1]).map(([c, x]) => row({ left: c, right: mad(x), rsub: pct(tot ? x / tot : 0), share: tot ? x / tot : 0, color: 'var(--ink-3)', onClick: () => go({ kind, cat: c }) }));
};

VIEWS.ipat = (v, { go }) => {
  const m = model(), { r, f } = m;
  const items = m.parts.map((p) => ({ p, k: wOf(p.id) }));
  const nodes = [hero({ label: `Valeur nette · ${scopeNote().toLowerCase()}`, amount: mad(r.equity), chips: [h('span', { class: 'muted' }, approx(r.equity)), r.ltv != null ? h('span', { class: 'delta ' + levelLtv(r.ltv) }, `endettement ${pct(r.ltv, 0)}`) : null] }),
    section('Comment elle se calcule'),
    h('div', { class: 'dt-list' }, row({ left: r.estimee ? 'Valeur estimée du bien' : 'Valeur du bien (au coût)', sub: r.estimee ? null : 'aucune estimation saisie : le coût est utilisé', right: mad(r.valeur), color: 'var(--immo)' }),
      row({ left: 'Dette restante', sub: 'prêts reçus − remboursements', right: '−' + mad(f.dette), color: 'var(--crit)' }), row({ left: 'Trésorerie du projet', sub: 'loyers encaissés − dépenses depuis le début', right: sg(f.treso), color: 'var(--accent-blue)' }),
      row({ left: 'Valeur nette', right: mad(r.equity), rsub: approx(r.equity) }))];
  if (r.plusValue != null) nodes.push(section('Plus-value latente'), h('div', { class: 'dt-list' }, row({ left: 'Valeur estimée − coût investi', sub: `coût investi : ${mad(f.cout)}`, right: sg(r.plusValue), rsub: f.cout > 0 ? pct(r.plusValue / f.cout, 1) : '' })));
  if (items.length > 1) nodes.push(section('Par projet'), h('div', { class: 'dt-list' }, items.map(({ p, k }) => row({ left: p.nom, sub: `ma part ${Math.round(p.part * 100)} %`, right: mad((p.valeurMad - p.detteMad + p.tresoMad) * k), share: r.equity > 0 ? ((p.valeurMad - p.detteMad + p.tresoMad) * k) / r.equity : 0, color: 'var(--immo)' }))));
  const mine = items.filter((x) => isMine(x.p) && S.data.projets.find((q) => q.id === x.p.id));
  if (mine.length) nodes.push(h('div', { class: 'dt-actions' }, mine.map(({ p }) => h('button', { type: 'button', class: 'btn', onClick: () => { closeDetail(); openProjet(S.data.projets.find((q) => q.id === p.id)); } }, icon('edit', 15), mine.length > 1 ? `Valeur estimée : ${p.nom}` : 'Mettre à jour la valeur estimée'))));
  nodes.push(note(h('p', null, 'La valeur nette est ce qui te reviendrait si tu vendais le bien à la valeur estimée, remboursais les prêts et récupérais la trésorerie du projet.'), h('p', null, `Les montants sont en dirhams (${scopeNote().toLowerCase()}).`)));
  return { title: LABEL.ipat, sub: scopeNote(), nodes };
};
LABEL.ipat = 'Valeur nette';

VIEWS.icash = (v, { st, go, pickMonth }) => {
  const m = model(st.from, st.to), f = m.f, p = m.period, tx = m.tx;
  const other = p.revC - p.loyers;
  const nodes = [hero({ label: st.from === st.to ? 'Cash-flow du mois' : 'Cash-flow de la période', amount: sg(p.cash), cls: p.cash >= 0 ? 'pos' : 'neg', chips: [h('span', { class: 'muted' }, approx(p.cash)), h('span', { class: 'muted' }, `moyenne 12 mois : ${sg(f.cash12 / 12)} / mois`)] }),
    stripOf(st, pickMonth, (k) => monthly(tx, { w: m.W, mad: toMad }, [k])[0].cash, 'var(--accent-blue)'),
    section('Comment il se calcule', 'revenus − charges − prêt'),
    h('div', { class: 'dt-list' }, row({ left: 'Loyers encaissés', right: '+' + mad(p.loyers), color: 'var(--flow-in)', share: p.revC ? p.loyers / p.revC : 0 }),
      other > 0.5 ? row({ left: 'Charges refacturées et autres revenus', right: '+' + mad(other), color: 'var(--flow-in)' }) : null,
      row({ left: 'Charges d’exploitation', right: '−' + mad(p.charges), color: 'var(--ink-3)', share: p.revC ? Math.min(1, p.charges / p.revC) : 0 }),
      row({ left: 'Remboursement de prêt', right: '−' + mad(p.remb), color: 'var(--crit)' }),
      row({ left: 'Cash-flow', right: sg(p.cash), rsub: approx(p.cash) }))];
  const cats = catRows(tx, st, go, 'icat');
  if (cats.length) nodes.push(section('Où partent les charges', 'touche une ligne pour voir les opérations'), h('div', { class: 'dt-list' }, cats));
  nodes.push(note(h('p', null, `Cash-flow = revenus courants − charges d’exploitation − remboursements de prêt. Sur 12 mois : ${sg(f.cash12)}, soit ${sg(f.cash12 / 12)} par mois.`), h('p', null, 'Les investissements (acquisition, travaux) et les mouvements entre associés n’y sont pas comptés.')));
  return { title: 'Cash-flow', sub: scopeLabel(st), nodes: nodes.filter(Boolean) };
};
LABEL.icash = 'Cash-flow';
VIEWS.icat = (v, { st }) => {
  const list = txOf().filter((t) => t.nature === 'Courant' && t.sens === 'Dépense' && t.categorie === v.cat && t.date.slice(0, 7) >= st.from && t.date.slice(0, 7) <= st.to);
  return { title: v.cat, sub: `Charges · ${scopeLabel(st)}`, nodes: [hero({ label: `${list.length} opération${list.length > 1 ? 's' : ''}`, amount: mad(sum(list, (t) => toMad(t) * wOf(t.projetId))) }), opsList(list)] };
};

VIEWS.iloy = (v, { st, go, pickMonth }) => {
  const m = model(st.from, st.to), pctC = m.expected > 0 ? m.paid / m.expected : null;
  const lotsAt = (k) => sum(m.lots, (l) => rentCell(l.nom, k).paid * wOf(l.projetId));
  const nodes = [hero({ label: st.from === st.to ? 'Loyers encaissés du mois' : 'Loyers encaissés', amount: mad(m.paid), chips: [m.expected > 0 ? h('span', { class: 'delta ' + (pctC >= 0.98 ? 'good' : pctC >= 0.8 ? 'flat' : 'bad') }, `${pct(pctC, 0)} de ${mad(m.expected)} attendus`) : null, h('span', { class: 'muted' }, approx(m.paid))] }),
    stripOf(st, pickMonth, lotsAt, 'var(--flow-in)'),
    section('Par lot', 'touche un lot pour son détail'),
    m.perLot.length ? h('div', { class: 'dt-list' }, m.perLot.map(({ lot: l, paid, expected }) => row({ left: `${lotCode(l.nom, l.code)} · ${shortLot(l.nom)}`, sub: (tenancyFor(l.nom, m.cur) || {}).nom || 'Vacant', right: mad(paid), rsub: expected > paid + 0.5 ? `reste ${mad(expected - paid)}` : expected ? 'soldé' : '', share: expected ? Math.min(1, paid / expected) : 0, color: paid >= expected - 0.5 ? 'var(--flow-in)' : 'var(--warn)', onClick: () => go({ kind: 'ilot', lot: l.nom }) }))) : h('div', { class: 'dt-empty' }, 'Aucun lot'),
    note(h('p', null, 'Encaissé = loyers réellement reçus (saisis ou encaissés) ; attendu = loyer prévu du contrat de chaque locataire, au prorata les mois d’entrée et de départ.'))];
  return { title: 'Loyers encaissés', sub: scopeLabel(st), nodes };
};
LABEL.iloy = 'Loyers encaissés';

VIEWS.ilot = (v) => {
  const l = S.lots.find((x) => x.nom === v.lot), cur = todayMonth();
  if (!l) return { title: 'Lot', nodes: [h('div', { class: 'dt-empty' }, 'Lot introuvable')] };
  const ten = tenancyFor(l.nom, cur), c = rentCell(l.nom, cur), mine = isMine(l), k = wOf(l.projetId);
  const nodes = [hero({ label: ten ? ten.nom : 'Lot vacant', amount: mad(ten ? ten.loyer : l.loyer || 0), chips: [chip(STK[c.status], `${ST[c.status]} · ${monthLong(cur).split(' ')[0]}`), ten && ten.charges ? h('span', { class: 'muted' }, `+ ${mad(ten.charges)} de charges`) : null] })];
  if (ten) nodes.push(h('div', { class: 'dt-list' }, row({ left: 'Entrée', right: ten.entree ? fmtDate(ten.entree) : '—' }), row({ left: 'Caution', right: ten.caution ? mad(ten.caution) : '—' }), ten.contact ? row({ left: 'Contact', right: ten.contact }) : null));
  const rows = [];
  for (let i = 0; i < 12; i++) {
    const m = addMonths(cur, -i), cc = rentCell(l.nom, m);
    if (cc.status === 'fut' || (cc.status === 'vac' && !cc.paid)) continue;
    const act = mine && ['due', 'late', 'part'].includes(cc.status) ? () => openCollect(l.nom, m) : cc.paid > 0 ? () => openCellDetails(l.nom, m) : null;
    rows.push(row({ left: monthLong(m), right: mad(cc.paid * k), rsub: ST[cc.status] + (cc.expected > cc.paid + 0.5 ? ` · reste ${mad(cc.expected - cc.paid)}` : ''), color: { paid: 'var(--flow-in)', part: 'var(--warn)', late: 'var(--crit)', due: 'var(--warn)' }[cc.status] || 'var(--ink-3)', onClick: act }));
  }
  nodes.push(section('12 derniers mois', mine ? 'touche un mois impayé pour encaisser' : ''), rows.length ? h('div', { class: 'dt-list' }, rows) : h('div', { class: 'dt-empty' }, 'Aucun loyer'));
  const acts = [];
  if (mine && ten) {
    const u = lateOf(ten);
    if (u.length) acts.push(h('button', { type: 'button', class: 'btn primary', onClick: () => quickSend(ten, 'WhatsApp', u[0].month, sum(u, (y) => y.amount)) }, icon('message', 15), 'Relancer par WhatsApp'));
    acts.push(h('button', { type: 'button', class: 'btn', onClick: () => { closeDetail(); openTenantForm(ten); } }, icon('edit', 15), 'Fiche locataire'), h('button', { type: 'button', class: 'btn', onClick: () => openMessage(ten, { kind: 'libre' }) }, icon('send', 15), 'Message'));
  } else if (mine) acts.push(h('button', { type: 'button', class: 'btn primary', onClick: () => { closeDetail(); openTenantForm({ lot: l.nom }); } }, icon('plus', 15), 'Nouveau locataire'));
  if (acts.length) nodes.push(h('div', { class: 'dt-actions' }, acts));
  return { title: `${lotCode(l.nom, l.code)} · ${shortLot(l.nom)}`, sub: 'Lot', nodes };
};
LABEL.ilot = 'Lot';

VIEWS.irend = () => {
  const m = model(), { r, f } = m;
  const nodes = [hero({ label: 'Rendement net · 12 derniers mois', amount: r.rendNet == null ? '—' : pct(r.rendNet, 2), chips: [r.rendBrut != null ? h('span', { class: 'delta ' + levelRend(r.rendNet) }, `brut ${pct(r.rendBrut, 2)}`) : null, r.rendNetValeur != null && r.estimee ? h('span', { class: 'muted' }, `${pct(r.rendNetValeur, 2)} sur la valeur estimée`) : null] }),
    r.rendNet == null ? h('div', { class: 'dt-empty' }, 'Ajoute l’acquisition et les travaux (catégorie « Investissement ») pour calculer le rendement.') : [goalBar(r.rendNet, 0.06), h('small', { class: 'muted' }, 'Repère : 6 % net = bon niveau pour du locatif')],
    section('Comment il se calcule'),
    h('div', { class: 'dt-list' }, row({ left: 'Loyers', sub: '12 derniers mois', right: mad(f.loyers12), color: 'var(--flow-in)' }), row({ left: 'Charges refacturées et autres revenus', right: mad(f.revC12 - f.loyers12), color: 'var(--flow-in)' }),
      row({ left: 'Charges d’exploitation', right: '−' + mad(f.charges12), rsub: r.chargeRatio != null ? `${pct(r.chargeRatio, 0)} des revenus` : '', color: 'var(--ink-3)' }),
      row({ left: 'Résultat net d’exploitation', right: sg(f.net12), rsub: approx(f.net12) }), row({ left: 'Coût investi', sub: 'acquisition + travaux', right: mad(f.cout) }))];
  const ins = m.lots.length ? projectsInScope().flatMap((p) => projectInsights(S, p, { lots: S.lots.filter((l) => l.projetId === p.id) })).filter((i) => ['rendement', 'charges', 'refact', 'loyers_bas'].includes(i.id)) : [];
  if (ins.length) nodes.push(section('À savoir'), h('div', { class: 'insights' }, ins.map(insightEl)));
  nodes.push(note(h('p', null, 'Rendement brut = loyers ÷ coût investi. Rendement net = (revenus − charges d’exploitation) ÷ coût investi, avant remboursement de prêt et impôt.')));
  return { title: 'Rendement net', sub: '12 derniers mois', nodes: nodes.flat() };
};
LABEL.irend = 'Rendement net';

VIEWS.iroi = () => {
  const m = model(), { r, f } = m;
  const nodes = [hero({ label: 'Retour sur ce que j’ai investi', amount: r.roiFP == null ? '—' : `${r.roiFP > 0 ? '+' : ''}${pct(r.roiFP, 1)}`, cls: r.roiFP == null ? '' : r.roiFP >= 0 ? 'pos' : 'neg', chips: [r.gainFP != null ? h('span', { class: 'delta ' + (r.gainFP >= 0 ? 'good' : 'bad') }, `gain ${sg(r.gainFP)}`) : null, h('span', { class: 'muted' }, 'non annualisé')] })];
  if (r.roiFP == null) nodes.push(h('div', { class: 'dt-empty' }, 'Saisis tes apports en capital (catégorie « Apport en capital », associé dans Tiers) pour calculer le ROI.'));
  else nodes.push(section('Comment il se calcule', '(valeur nette + retraits − apports) ÷ apports'),
    h('div', { class: 'dt-list' }, row({ left: 'Mes apports en capital', right: mad(f.apports), color: 'var(--accent-blue)' }), row({ left: 'Retraits déjà perçus', right: '+' + mad(f.retraits), color: 'var(--flow-in)' }),
      row({ left: 'Valeur nette du bien', sub: 'valeur − dette + trésorerie', right: '+' + mad(r.equity), color: 'var(--immo)' }), row({ left: 'Gain total', right: sg(r.gainFP), rsub: approx(r.gainFP) })),
    section('Retour sur capital'),
    goalBar(r.pctRecovered, 1), h('small', { class: 'muted' }, `${pct(r.pctRecovered, 0)} de mes apports déjà récupérés (retraits + trésorerie)`),
    h('div', { class: 'dt-list' }, row({ left: 'Reste à récupérer', right: mad(r.remaining) }), row({ left: 'Cash-flow des 12 mois', right: sg(f.cash12), rsub: `${sg(f.cash12 / 12)} / mois` }),
      row({ left: 'Retour complet estimé', sub: 'au rythme du cash-flow actuel', right: r.paybackYears == null ? 'indéterminé' : r.paybackYears === 0 ? 'Fait' : `${r.paybackYears.toFixed(1).replace('.', ',')} ans`, rsub: r.paybackYears ? `vers ${addMonths(m.cur, Math.ceil(r.paybackYears * 12)).slice(0, 4)}` : '' }),
      row({ left: 'Cash-on-cash', sub: 'cash-flow ÷ apports', right: r.cashOnCash == null ? '—' : pct(r.cashOnCash, 1) })));
  nodes.push(note(h('p', null, 'Le ROI mesure ce que tu as gagné par rapport à l’argent que tu as réellement mis (le prêt n’est pas ton argent). Il inclut la valeur du bien : sans estimation saisie, la valeur retenue est le coût, donc la plus-value n’est pas comptée.'),
    h('p', null, 'Le détail des comptes entre associés et la projection du capital sont dans « Mes mesures clés ».')));
  return { title: 'ROI sur mes apports', sub: scopeNote(), nodes };
};
LABEL.iroi = 'ROI';

VIEWS.iocc = (v, { st, go }) => {
  const m = model(st.from, st.to), o = m.occP;
  const nodes = [hero({ label: 'Taux d’occupation', amount: o.rate == null ? '—' : pct(o.rate, 1), chips: [h('span', { class: 'delta ' + levelOcc(o.rate) }, `${m.loues} / ${m.lots.length} lots loués aujourd’hui`), o.vacancyLoss > 0 ? h('span', { class: 'delta bad' }, `vacance ≈ ${mad(o.vacancyLoss)}`) : null] }),
    section('Par lot', scopeLabel(st)),
    m.lots.length ? h('div', { class: 'dt-list' }, o.perLot.map((x) => { const l = S.lots.find((q) => q.nom === x.lot), ten = tenancyFor(x.lot, m.cur);
      return row({ left: `${lotCode(x.lot, x.code)} · ${shortLot(x.lot)}`, sub: ten ? `${ten.nom} · depuis ${ten.entree ? fmtDate(ten.entree) : '—'}` : 'Vacant aujourd’hui', right: pct(x.rate, 0), rsub: `${x.totalDays - x.occupiedDays} j vacants`, share: x.rate, color: x.rate >= 0.92 ? 'var(--flow-in)' : x.rate >= 0.8 ? 'var(--warn)' : 'var(--crit)', onClick: () => go({ kind: 'ilot', lot: l ? l.nom : x.lot }) }); })) : h('div', { class: 'dt-empty' }, 'Aucun lot'),
    note(h('p', null, 'Occupation = jours loués ÷ jours disponibles de chaque lot sur la période. La vacance estimée valorise les jours vides au loyer du lot : c’est le manque à gagner.'), h('p', null, 'Repère : au-dessus de 92 %, c’est un bon niveau ; en dessous de 80 %, il faut agir (loyer, état du lot, annonce).'))];
  return { title: 'Occupation', sub: scopeLabel(st), nodes };
};
LABEL.iocc = 'Occupation';

VIEWS.iimp = (v, { go }) => {
  const m = model(), mine = m.late;
  const nodes = [hero({ label: 'À récupérer', amount: mad(m.lateTotal), cls: m.lateTotal > 0 ? 'neg' : 'pos', chips: [h('span', { class: 'muted' }, `${mine.length} locataire${mine.length > 1 ? 's' : ''} · ${approx(m.lateTotal)}`)] })];
  if (!mine.length) nodes.push(h('div', { class: 'dt-empty' }, 'Tous les loyers sont à jour.'));
  else nodes.push(h('div', { class: 'dt-list' }, mine.map(({ t, u }) => { const amount = sum(u, (y) => y.amount);
    return h('div', { class: 'dt-row static ih-late' }, h('span', { class: 'dt-rl' }, h('b', null, t.nom), h('small', null, `${shortLot(t.lot)} · ${u.map((x) => monthShort(x.month) + ' ' + x.month.slice(2, 4)).reverse().join(', ')}`)), h('span', { class: 'dt-rr' }, h('b', { class: 'num' }, mad(amount))),
      h('span', { class: 'dt-actions ih-send' }, h('button', { type: 'button', class: 'btn sm primary', onClick: () => quickSend(t, 'WhatsApp', u[0].month, amount) }, icon('message', 14), 'WhatsApp'), h('button', { type: 'button', class: 'btn sm', onClick: () => quickSend(t, 'SMS', u[0].month, amount) }, icon('send', 14), 'SMS'), h('button', { type: 'button', class: 'btn sm ghost', onClick: () => go({ kind: 'ilot', lot: t.lot }) }, 'Voir le lot'))); })));
  if (m.lots.some(isMine)) nodes.push(h('button', { type: 'button', class: 'btn primary lg dt-cta', onClick: () => { closeDetail(); openCollectAll(m.cur); } }, icon('check', 16), `Encaisser les loyers de ${monthLong(m.cur).split(' ')[0]}`));
  nodes.push(note(h('p', null, 'Le message s’ouvre dans WhatsApp ou Messages avec le texte prêt : c’est toi qui appuies sur Envoyer. Le numéro vient de la fiche du locataire.')));
  return { title: 'Loyers à récupérer', sub: scopeNote(), nodes };
};
LABEL.iimp = 'À récupérer';

const projectsInScope = () => { const P = curProjet(); return P ? [P] : projetsVisibles(); };
const insightEl = (i) => h('div', { class: 'insight ' + i.kind }, h('div', { class: 'it' }, h('span', null, i.title), h('span', { class: 'iv num' }, i.value || '')), h('p', null, i.text), i.advice ? h('p', { class: 'advice' }, icon('info', 13), i.advice) : null);
VIEWS.imes = () => {
  const m = model(), { r, f } = m, mn = (v, d = 1) => (v == null ? '—' : pct(v, d));
  const ps = projectsInScope();
  const nodes = [hero({ label: 'Rendement brut · 12 mois', amount: mn(r.rendBrut), chips: [h('span', { class: 'delta ' + levelRend(r.rendNet) }, `net ${mn(r.rendNet)}`)] }),
    section('Mes mesures clés', 'en un coup d’œil'),
    h('div', { class: 'dt-list' },
      row({ left: 'Rendement net', sub: 'repère : 6 %', right: mn(r.rendNet), color: 'var(--flow-in)', onClick: null }),
      row({ left: 'Cash-on-cash', sub: 'cash-flow 12 mois ÷ apports', right: mn(r.cashOnCash), color: 'var(--accent-blue)' }),
      row({ left: 'Retour sur capital', sub: 'années pour récupérer les apports', right: r.paybackYears == null ? '—' : r.paybackYears === 0 ? 'Fait' : `${r.paybackYears.toFixed(1).replace('.', ',')} ans`, color: 'var(--bourse)' }),
      row({ left: 'Endettement', sub: 'dette ÷ valeur du bien · repère < 50 %', right: mn(r.ltv, 0), color: 'var(--crit)' }),
      row({ left: 'Couverture de la dette', sub: 'résultat net ÷ remboursements · repère ≥ 1,25', right: r.dscr == null ? '—' : r.dscr.toFixed(2).replace('.', ','), rsub: r.dscr == null ? 'pas de prêt' : levelDscr(r.dscr) === 'good' ? 'confortable' : levelDscr(r.dscr) === 'flat' ? 'juste' : 'insuffisante', color: 'var(--warn)' }),
      row({ left: 'Charges ÷ revenus', sub: 'repère : < 35 %', right: mn(r.chargeRatio, 0), color: 'var(--ink-3)' }))];
  const ins = ps.flatMap((p) => projectInsights(S, p, { lots: S.lots.filter((l) => l.projetId === p.id), balances: partnerBalances(S, p, assocOpts(p)), recovery: capitalRecovery(S, p) }));
  if (ins.length) nodes.push(section('Analyses et conseils', 'calculés sur 12 mois'), h('div', { class: 'insights' }, ins.map(insightEl)));
  nodes.push(section('Associés et capital'), ...ps.flatMap((p) => [h('div', { class: 'flatcard keep' }, associatesCard(p)), h('div', { class: 'flatcard keep' }, capitalCard(p))]));
  nodes.push(note(h('p', null, 'Les repères (6 % net, endettement < 50 %, couverture ≥ 1,25, charges < 35 %) sont des usages courants de l’immobilier locatif : à adapter à ta stratégie.')));
  return { title: 'Mes mesures clés', sub: '12 derniers mois', nodes };
};
LABEL.imes = 'Mes mesures clés';
