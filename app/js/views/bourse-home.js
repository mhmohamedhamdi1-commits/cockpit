// Page Bourse de l'application Finance : même logique que l'accueil — des tuiles cliquables, aucun texte d'analyse sur la page ;
// le détail (répartition, performance, dividendes, jour, ordres) est dans les fiches (detail.js). Les autres éditions gardent la page complète (bourse.js).
import { h, icon, eur, money, pct, fmtDate, monthShort, monthLong } from '../util.js';
import { S } from '../state.js';
import { M, fxOf, ordres, refreshQuotes, sectorOf } from '../market.js';
import { portfolio } from '../core.js';
import { segmented, empty } from '../ui.js';
import { seriesChart, donut, PALETTE } from '../charts.js';
import { lastMonths, monthOf } from '../home-calc.js';
import { VIEWS, LABEL, openDetail, hero, note, section, row, signed } from './detail.js';
import { openPosition, openOrder, evolution } from './bourse.js';

const sp = (v, d = 1) => (v == null || !isFinite(v) ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${pct(Math.abs(v), d)}`);
const tone = (v) => (v == null ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '');
const chip = (kind, text, ic) => h('span', { class: 'delta ' + kind }, ic ? icon(ic, 12) : null, text);
const chartType = () => (S.chartType === 'line' ? 'line' : 'bar');
const pf = () => portfolio(ordres(), M.quotes, fxOf);

// ---------- calculs ----------
// Variation du jour : chaque titre a sa variation (cours / veille − 1) ; delta = valeur − valeur de la veille
function dayMove(p) {
  let delta = 0, base = 0; const rows = [];
  for (const x of p.open) {
    if (x.change == null || x.value == null) continue;
    const prev = x.value / (1 + x.change), dl = x.value - prev;
    delta += dl; base += prev; rows.push({ p: x, dl, pct: x.change });
  }
  return { delta, pct: base ? delta / base : null, rows: rows.sort((a, b) => b.dl - a.dl), n: rows.length };
}
// Dividendes nets (après frais, en euros) des 12 derniers mois, par mois et par titre
function dividends() {
  const months = lastMonths(monthOf(S.today), 12), by = new Map(months.map((k) => [k, 0])), titres = new Map();
  let total = 0;
  for (const o of ordres()) {
    if (o.sens !== 'Dividende') continue;
    const k = o.date.slice(0, 7);
    if (!by.has(k)) continue;
    const v = ((o.quantite ? o.quantite * o.prix : o.prix) - (o.frais || 0)) * (fxOf(o.devise) || 1);
    by.set(k, by.get(k) + v); total += v;
    const n = o.nom || o.symbole; titres.set(n, (titres.get(n) || 0) + v);
  }
  return { months, by, total, titres: [...titres.entries()].sort((a, b) => b[1] - a[1]) };
}

// ---------- page ----------
function tile({ id, label, value, sub, size = '', onClick }) {
  return h('button', { type: 'button', class: `card kt ${size}`, 'data-kpi': id, 'aria-label': `${label} : ${typeof value === 'string' ? value : ''}. Voir le détail`, onClick },
    h('span', { class: 'kt-h' }, h('span', { class: 'kt-l' }, label), icon('right', 14)), h('b', { class: 'kt-v num' }, value), sub ? h('span', { class: 'kt-s' }, sub) : null);
}

export function renderHome() {
  const p = pf(), t = p.total;
  if (!ordres().length) {
    return [h('div', { class: 'card welcome' }, h('div', { class: 'wl-ic' }, icon('trend', 28)), h('h2', null, 'Ta bourse'), h('p', null, 'Ajoute tes achats (titre, quantité, prix) : la valeur est suivie en continu aux cours du marché.'),
      h('div', { class: 'wl-act' }, h('button', { class: 'btn primary lg', type: 'button', onClick: () => openOrder() }, icon('plus', 16), 'Ajouter un ordre')))];
  }
  const day = dayMove(p), dv = dividends();
  const when = M.loading ? 'actualisation des cours…' : M.loadedAt ? `Cours de ${new Date(M.loadedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : '';
  const warn = M.error ? `Cours indisponibles (${M.error}) : valeurs au prix de revient.` : t.missing ? `${t.missing} titre${t.missing > 1 ? 's' : ''} sans cours : valorisé${t.missing > 1 ? 's' : ''} au prix de revient.` : '';
  const head = h('div', { class: 'bh' }, h('div', { class: 'bs' }, h('span', null, when), warn ? h('span', { class: 'bw' }, icon('alert', 13), warn) : null),
    h('div', { class: 'bb' }, h('button', { class: 'btn sm ghost', type: 'button', onClick: () => refreshQuotes(true) }, icon('repeat', 14), 'Actualiser'),
      h('button', { class: 'btn sm primary', type: 'button', onClick: () => openOrder() }, icon('plus', 15), 'Ajouter un ordre')));
  const pctL = t.cost ? t.latent / t.cost : null;
  const tiles = [
    tile({ id: 'bval', label: 'Valeur du portefeuille', size: 'big', value: eur(t.value), onClick: () => openDetail('bval'), sub: h('span', { class: 'muted' }, `${p.open.length} ligne${p.open.length > 1 ? 's' : ''} · coût ${eur(t.cost)}`) }),
    tile({ id: 'blat', label: 'Plus-value latente', size: 'big', value: h('span', { class: tone(t.latent) }, signed(t.latent)), onClick: () => openDetail('blat'), sub: pctL == null ? null : chip(t.latent >= 0 ? 'good' : 'bad', sp(pctL), t.latent >= 0 ? 'up' : 'down') }),
  ];
  const kpis = [
    tile({ id: 'bday', label: 'Aujourd’hui', value: day.n ? h('span', { class: tone(day.delta) }, signed(day.delta)) : '—', onClick: () => openDetail('bday'), sub: day.n ? chip(day.delta >= 0 ? 'good' : 'bad', sp(day.pct, 2), day.delta >= 0 ? 'up' : 'down') : h('span', { class: 'muted' }, 'cours du jour indisponibles') }),
    tile({ id: 'broi', label: 'ROI global', value: t.roi == null ? '—' : h('span', { class: tone(t.roi) }, sp(t.roi)), onClick: () => openDetail('broi'), sub: h('span', { class: 'muted' }, `gain ${signed(t.gain)} · non annualisé`) }),
    tile({ id: 'bdiv', label: 'Dividendes 12 mois', value: eur(dv.total), onClick: () => openDetail('bdiv'), sub: h('span', { class: 'muted' }, t.value && dv.total ? `rendement ${pct(dv.total / t.value, 1)}` : 'aucun dividende') }),
  ];
  const titres = [...p.open].sort((a, b) => (b.value ?? b.cost) - (a.value ?? a.cost));
  const list = h('div', { class: 'card bt' }, h('header', null, h('h2', null, 'Mes titres'), h('span', { class: 'sub' }, `${titres.length}`)),
    h('div', { class: 'dt-list' }, titres.map((x) => row({ left: x.nom || x.symbole, sub: [x.symbole, x.compte].filter(Boolean).join(' · ') + (x.change != null ? ` · jour ${sp(x.change, 2)}` : ''),
      right: eur(x.value ?? x.cost), rsub: x.latentPct == null ? '' : sp(x.latentPct), color: x.latent == null ? 'var(--ink-3)' : x.latent >= 0 ? 'var(--good)' : 'var(--crit)', onClick: () => openPosition(x.symbole) }))),
    row({ left: 'Historique des ordres', sub: `${ordres().length} ordre${ordres().length > 1 ? 's' : ''}`, right: '', lead: icon('list', 18), onClick: () => openDetail('bord') }));
  return [head, h('div', { class: 'home-top' }, tiles), h('div', { class: 'home-kpis b3' }, kpis), list];
}

// ---------- fiches ----------
const nm = (x) => x.nom || x.symbole;
const posRows = (items, { value, rsub, color, sub }) => {
  const max = Math.max(1e-9, ...items.map((x) => Math.abs(value(x))));
  return h('div', { class: 'dt-list' }, items.map((x) => row({ left: nm(x), sub: sub ? sub(x) : null, right: signed(value(x)), rsub: rsub(x), share: Math.abs(value(x)) / max, color: color(x), onClick: () => openPosition(x.symbole) })));
};
const gl = (v) => (v >= 0 ? 'var(--good)' : 'var(--crit)');

// Valeur : évolution 12 mois + répartition (titre / secteur / type / compte au choix, dans la fiche)
VIEWS.bval = (v, { st, pickMonth }) => {
  const p = pf(), t = p.total, by = v.by || 'titre';
  const groups = new Map();
  for (const x of p.open) {
    const k = by === 'titre' ? nm(x) : by === 'type' ? (x.type || 'Autre') : by === 'secteur' ? sectorOf(x) : (x.compte || 'Autre');
    const g = groups.get(k) || { label: k, value: 0, n: 0, sym: x.symbole };
    g.value += x.value ?? x.cost; g.n++; groups.set(k, g);
  }
  const items = [...groups.values()].sort((a, b) => b.value - a.value).map((g, i) => ({ ...g, color: PALETTE[i % PALETTE.length] }));
  const ev = (evolution(p) || []).slice(-12);
  const nodes = [hero({ label: 'Valeur de marché', amount: eur(t.value), chips: [h('span', { class: 'muted' }, `coût ${eur(t.cost)} · ${p.open.length} ligne${p.open.length > 1 ? 's' : ''}`)] })];
  if (ev.length > 1) nodes.push(section('Évolution', '12 derniers mois, fin de mois'), seriesChart({ labels: ev, type: chartType(), title: 'Évolution du portefeuille', series: [{ name: 'Valeur', color: '#007AFF', values: ev.map((x) => x.value) }, { name: 'Prix de revient', color: '#8E8E93', values: ev.map((x) => x.cost) }] }));
  nodes.push(section('Répartition'),
    segmented([{ value: 'titre', label: 'Titre' }, { value: 'secteur', label: 'Secteur' }, { value: 'type', label: 'Type' }, { value: 'compte', label: 'Compte' }], by, (x) => { v.by = x; pickMonth(st.to); }, 'sm'),   // pickMonth sert ici à redessiner la fiche
    h('div', { class: 'dt-alloc' }, donut(items.map((i) => ({ label: i.label, value: i.value, color: i.color })), { size: 150, center: '' }),
      h('div', { class: 'dt-list' }, items.map((i) => row({ left: i.label, sub: by === 'titre' ? null : `${i.n} ligne${i.n > 1 ? 's' : ''}`, right: eur(i.value), rsub: pct(t.value ? i.value / t.value : 0), share: t.value ? i.value / t.value : 0, color: i.color, onClick: by === 'titre' ? () => openPosition(i.sym) : undefined })))),
    note(h('p', null, 'Valeur = quantité × cours du marché (Yahoo Finance, parfois différé). Un titre sans cours est compté à son prix de revient.')));
  return { title: LABEL.bval, sub: 'cours du marché', nodes };
};
LABEL.bval = 'Valeur du portefeuille';

// Plus-value latente par titre + estimation fiscale
VIEWS.blat = () => {
  const p = pf(), t = p.total, items = p.open.filter((x) => x.latent != null).sort((a, b) => b.latent - a.latent);
  return { title: LABEL.blat, sub: 'gain ou perte non encaissé', nodes: [
    hero({ label: 'Si tu vendais tout aujourd’hui', amount: signed(t.latent), cls: tone(t.latent), chips: [t.cost ? chip(t.latent >= 0 ? 'good' : 'bad', sp(t.latent / t.cost)) : null, h('span', { class: 'muted' }, `sur ${eur(t.cost)} de prix de revient`)] }),
    section('Par titre', 'touche un titre pour le détail et la simulation de vente'),
    items.length ? posRows(items, { value: (x) => x.latent, rsub: (x) => sp(x.latentPct), color: (x) => gl(x.latent), sub: (x) => `PRU ${eur(x.pru, 2)} · valeur ${eur(x.value ?? x.cost)}` }) : h('div', { class: 'dt-empty' }, 'Aucun titre'),
    h('div', { class: 'dt-list' }, row({ left: 'Frais payés', sub: 'courtage, tous ordres', right: eur(t.fees, 2) }), row({ left: 'Plus-values déjà encaissées', sub: 'méthode du prix moyen pondéré', right: signed(t.realized) }),
      row({ left: 'Impôt estimé si tout est vendu', sub: 'flat tax 30 % sur la plus-value latente (CTO) — indicatif', right: eur(Math.max(0, t.latent) * 0.3) })),
    note(h('p', null, 'Estimation indicative : hors abattements et situations particulières (PEA de plus de 5 ans : 17,2 %).'))] };
};
LABEL.blat = 'Plus-value latente';

// Aujourd'hui : gagnants et perdants
VIEWS.bday = () => {
  const d = dayMove(pf()), win = d.rows.filter((r) => r.dl > 0), lose = d.rows.filter((r) => r.dl < 0).reverse();
  const list = (rs) => h('div', { class: 'dt-list' }, rs.map((r) => row({ left: nm(r.p), sub: r.p.symbole, right: signed(r.dl), rsub: sp(r.pct, 2), color: gl(r.dl), onClick: () => openPosition(r.p.symbole) })));
  return { title: LABEL.bday, sub: 'variation depuis la clôture de la veille', nodes: [
    hero({ label: 'Variation du jour', amount: d.n ? signed(d.delta) : '—', cls: tone(d.delta), chips: [d.n ? chip(d.delta >= 0 ? 'good' : 'bad', sp(d.pct, 2), d.delta >= 0 ? 'up' : 'down') : null] }),
    win.length ? [section('En hausse'), list(win)] : null, lose.length ? [section('En baisse'), list(lose)] : null,
    !d.n ? h('div', { class: 'dt-empty' }, 'Cours du jour indisponibles pour le moment.') : null,
    note(h('p', null, 'Calculé titre par titre : valeur d’aujourd’hui − valeur à la clôture de la veille. Les marchés fermés (week-end, jours fériés) n’affichent aucun mouvement.'))].flat().filter(Boolean) };
};
LABEL.bday = 'Aujourd’hui';

// ROI global : décomposition et performance par titre
VIEWS.broi = () => {
  const p = pf(), t = p.total, perf = p.positions.filter((x) => x.roi != null).sort((a, b) => b.roi - a.roi);
  const max = Math.max(1e-9, ...perf.map((x) => Math.abs(x.roi)));
  return { title: LABEL.broi, sub: 'rendement total depuis le début', nodes: [
    hero({ label: 'Gain total sur le capital investi', amount: t.roi == null ? '—' : sp(t.roi), cls: tone(t.roi), chips: [h('span', { class: 'muted' }, `${signed(t.gain)} sur ${eur(t.invested)} investis`)] }),
    section('D’où vient le gain'),
    h('div', { class: 'dt-list' }, row({ left: 'Plus-value latente', sub: 'titres encore détenus', right: signed(t.latent), color: gl(t.latent) }), row({ left: 'Plus-values encaissées', sub: 'ventes passées', right: signed(t.realized), color: gl(t.realized) }),
      row({ left: 'Dividendes reçus', right: signed(t.dividends), color: 'var(--good)' }), row({ left: 'Gain total', sub: `dont frais de courtage ${eur(t.fees, 2)}`, right: signed(t.gain) })),
    section('Performance par titre', 'ROI total'),
    perf.length ? h('div', { class: 'dt-list' }, perf.map((x) => row({ left: nm(x), sub: x.open ? x.symbole : `${x.symbole} · soldée`, right: sp(x.roi), share: Math.abs(x.roi) / max, color: gl(x.roi), onClick: () => openPosition(x.symbole) }))) : h('div', { class: 'dt-empty' }, 'Pas encore de performance mesurable'),
    note(h('p', null, 'ROI = (plus-value latente + plus-values encaissées + dividendes) ÷ capital investi. Il n’est pas annualisé : un ROI de 22 % sur 5 ans n’est pas un 22 % par an.'))] };
};
LABEL.broi = 'ROI global';

// Dividendes : 12 mois et par titre
VIEWS.bdiv = () => {
  const dv = dividends(), t = pf().total;
  const labels = dv.months.map((k) => ({ key: k, label: monthShort(k), sub: k.endsWith('-01') ? k.slice(0, 4) : '', full: monthLong(k) }));
  return { title: LABEL.bdiv, sub: '12 derniers mois, nets de frais', nodes: [
    hero({ label: 'Dividendes reçus', amount: eur(dv.total), chips: [t.value && dv.total ? chip('good', `rendement ${pct(dv.total / t.value, 1)}`) : null] }),
    dv.total > 0 ? [seriesChart({ labels, type: chartType(), title: 'Dividendes par mois', series: [{ name: 'Dividendes', color: 'var(--flow-in)', values: dv.months.map((k) => dv.by.get(k)) }] }),
      section('Par titre'), h('div', { class: 'dt-list' }, dv.titres.map(([n, x]) => row({ left: n, right: eur(x), rsub: pct(dv.total ? x / dv.total : 0), share: dv.total ? x / dv.total : 0, color: 'var(--good)' })))]
      : h('div', { class: 'dt-empty' }, 'Aucun dividende sur les 12 derniers mois.'),
    note(h('p', null, 'Rendement = dividendes des 12 derniers mois ÷ valeur actuelle du portefeuille. Pour en suivre un, ajoute un ordre de type « Dividende ».'))].flat().filter(Boolean) };
};
LABEL.bdiv = 'Dividendes';

// Historique des ordres
VIEWS.bord = () => {
  const os = [...ordres()].sort((a, b) => (a.date < b.date ? 1 : -1));
  const amt = (o) => money(o.sens === 'Dividende' && !o.quantite ? o.prix : o.quantite * o.prix, o.devise, 2);
  return { title: LABEL.bord, sub: 'touche un ordre pour le modifier', nodes: [
    hero({ label: 'Ordres passés', amount: String(os.length) }),
    os.length ? h('div', { class: 'dt-list' }, os.slice(0, 300).map((o) => h('button', { type: 'button', class: 'dt-op', onClick: () => openOrder(o) },
      h('span', { class: 'dt-rl' }, h('b', null, nm(o)), h('small', null, `${fmtDate(o.date).replace(/ \d{4}$/, '')} ${o.date.slice(0, 4)} · ${o.sens}${o.quantite ? ` · ${o.quantite} × ${money(o.prix, o.devise, 2)}` : ''} · ${o.compte}`)), h('span', { class: 'num' }, amt(o)))))
      : empty('Aucun ordre', ''),
    os.length > 300 ? h('div', { class: 'muted dt-more' }, `… et ${os.length - 300} autres`) : null].flat().filter(Boolean) };
};
LABEL.bord = 'Historique des ordres';
