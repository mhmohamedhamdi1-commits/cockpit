import { h, icon, clear, monthLabel, monthLong, addMonths, monthNames, monthShort, CURRENCIES } from './util.js';
import { S, load, loadPrefs, savePrefs, subscribe, emit, reload, setPeriod, setActivity, startSync, flush, wipeLocal, stopSync, partLabel, immoProjets, isSimple } from './state.js';
import { segmented, popover, toast, modal } from './ui.js';
import { ensureAuth, watchRecovery, logout } from './auth.js';
import { initLock } from './lock.js';
import { maybeOfferFaceId } from './views/security-settings.js';
import { sb } from './supa.js';
import { computeAlerts } from './core.js';
import { exportExcel } from './data.js';
import { enhance, closeMax } from './enhance.js';
import { applyAppearance, applyPrivacy, togglePrivacy, eyeButton } from './theme.js';
import { setLang, LANGS } from './i18n.js';
import { openTxForm } from './txform.js';
import * as opsView from './views/ops.js';
import * as immo from './views/immo.js';
import * as wealth from './views/wealth.js';
import * as recurring from './views/recurring.js';
import * as settings from './views/settings.js';
import * as bourse from './views/bourse.js';
import * as vigie from './views/vigie.js';
import * as imports from './views/imports.js';
import * as reportView from './views/report.js';
import * as home from './views/home.js';
import * as immoBureau from './views/immo-bureau.js';
import * as immoBiens from './views/immo-biens.js';
import * as immoLocations from './views/immo-locations.js';
import * as immoLocataires from './views/immo-locataires.js';
import * as immoFinances from './views/immo-finances.js';
import * as immoDocuments from './views/immo-documents.js';
import * as immoOutils from './views/immo-outils.js';
import { periodChoices } from './home-calc.js';
import { ED, hasRoute, isPerso, isImmo, alertVisible } from './edition.js';

// main : sections principales (toujours visibles) ; les autres sont regroupées sous « Plus » dans le menu
const ALL_ROUTES = {
  dashboard: { label: 'Accueil', ic: 'dash', v: home },
  report: { label: 'Reporting', ic: 'sheet', v: reportView },
  ops: { label: 'Opérations', ic: 'list', v: opsView },
  imports: { label: isPerso ? 'Importer un relevé' : 'À valider', ic: 'inbox', v: imports },
  immo: { label: 'Immobilier', ic: 'building', v: isImmo ? immoBureau : immo },
  biens: { label: 'Biens', ic: 'building', v: immoBiens },
  locations: { label: 'Locations', ic: 'key', v: immoLocations },
  locataires: { label: 'Locataires', ic: 'user', v: immoLocataires },
  finances: { label: 'Finances', ic: 'wallet', v: immoFinances },
  documents: { label: 'Documents', ic: 'file', v: immoDocuments },
  outils: { label: 'Outils', ic: 'sliders', v: immoOutils },
  loyers: { label: 'Loyers', ic: 'key', v: immo },   // Finance Immo : l'écran de gestion complet (grille des loyers, locataires, associés, capital, lots)
  wealth: { label: 'Patrimoine', ic: 'bank', v: wealth },
  bourse: { label: 'Bourse', ic: 'trend', v: bourse },
  vigie: { label: 'Vigie', ic: 'target', v: vigie },   // brique indépendante : aide à la décision bourse (exécution manuelle)
  recurring: { label: 'Automatismes', ic: 'repeat', v: recurring },
  settings: { label: 'Paramètres', ic: 'sliders', v: settings },
};
// routes de l'application publiée (Finance ou Finance Immo) ; « main » = toujours visibles dans le menu
const ROUTES = Object.fromEntries(Object.entries(ALL_ROUTES).filter(([k]) => hasRoute(k) && (k !== 'loyers' || isImmo)).map(([k, r]) => [k, { ...r, main: ED.main.includes(k) }]));
if (isImmo && ROUTES.immo) ROUTES.immo = { ...ROUTES.immo, label: 'Bureau', ic: 'dash' };
if (isImmo && ROUTES.report) ROUTES.report = { ...ROUTES.report, label: 'Bilan' };   // Finance Immo : l'écran Immobilier est l'accueil

// ---------- apparence : voir theme.js (mode, thèmes de couleur, mode présentation) ----------
export const applyTheme = applyAppearance;
export { applyPrivacy };

// ---------- période ----------
function periodText() {
  const { from, to } = S.period;
  if (from === to) return monthLong(from);
  if (from.slice(0, 4) === to.slice(0, 4)) return `${monthLabel(from).split(' ')[0]} → ${monthLabel(to)}`;
  return `${monthLabel(from)} → ${monthLabel(to)}`;
}
const firstMonth = () => S.data.tx.reduce((m, t) => (t.date < m ? t.date : m), S.today).slice(0, 7);
// Nom court de la période : « novembre 2026 » (un mois), ou le nom du raccourci (« 3 derniers mois »), sinon « janv. → nov. 2026 »
function periodName() {
  const { from, to } = S.period, cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  if (from === to) return cap(monthLong(from));
  const ch = periodChoices(S.today, firstMonth()).find((c) => c.from === from && c.to === to);
  return cap(ch ? ch.label : periodText());
}
// Filtre simplifié : un choix de raccourcis (mois courant, mois dernier, 3 mois, année…), « un mois précis » et, en dernier recours, une période libre
function openPeriod(anchor) {
  const choices = periodChoices(S.today, firstMonth()), cur = S.today.slice(0, 7);
  let pop, open = '', year = +S.period.to.slice(0, 4), yF = +S.period.from.slice(0, 4), yT = +S.period.to.slice(0, 4);
  const root = h('div', { class: 'pmenu', role: 'menu' });
  const pick = (a, b) => { setPeriod(a, b); pop.close(); };
  const monthGrid = () => h('div', { class: 'pmonths' },
    h('div', { class: 'pyr' }, h('button', { class: 'btn ghost icon sm', type: 'button', 'aria-label': 'Année précédente', onClick: () => { year--; draw(); } }, icon('left', 16)), year, h('button', { class: 'btn ghost icon sm', type: 'button', 'aria-label': 'Année suivante', disabled: year >= +cur.slice(0, 4), onClick: () => { year++; draw(); } }, icon('right', 16))),
    h('div', { class: 'pgrid' }, monthNames.map((n, i) => { const k = `${year}-${String(i + 1).padStart(2, '0')}`; return h('button', { type: 'button', class: S.period.from === k && S.period.to === k ? 'on' : '', disabled: k > cur, onClick: () => pick(k, k) }, monthShort(k)); })));
  const customPickers = () => {
    const mp = (title, which) => {
      const y = which === 'from' ? yF : yT, sel = S.period[which];
      const mths = monthNames.map((n, i) => {
        const k = `${y}-${String(i + 1).padStart(2, '0')}`, inR = k > S.period.from && k < S.period.to;
        return h('button', { type: 'button', class: k === sel ? 'on' : inR ? 'in' : '', onClick: () => {
          let { from, to } = S.period;
          if (which === 'from') { from = k; if (to < from) to = k; } else { to = k; if (from > to) from = k; }
          setPeriod(from, to); yF = +from.slice(0, 4); yT = +to.slice(0, 4); draw();
        } }, monthShort(k));
      });
      const step = (d) => { if (which === 'from') yF += d; else yT += d; draw(); };
      return h('div', { class: 'mp' }, h('div', { class: 'ttl' }, title), h('div', { class: 'yr' }, h('button', { class: 'btn ghost icon sm', type: 'button', onClick: () => step(-1) }, icon('left', 16)), y, h('button', { class: 'btn ghost icon sm', type: 'button', onClick: () => step(1) }, icon('right', 16))), h('div', { class: 'ms' }, mths));
    };
    return h('div', { class: 'pcustom' }, h('div', { class: 'period' }, mp('De', 'from'), mp('À', 'to')));
  };
  function draw() {
    clear(root);
    for (const c of choices) {
      const on = S.period.from === c.from && S.period.to === c.to;
      root.append(h('button', { type: 'button', class: 'pit' + (on ? ' on' : ''), role: 'menuitem', onClick: () => pick(c.from, c.to) }, c.label, on ? h('span', { class: 'ck' }, icon('check', 16)) : null));
    }
    root.append(h('div', { class: 'psep' }),
      h('button', { type: 'button', class: 'pit pmore', 'aria-expanded': String(open === 'month'), onClick: () => { open = open === 'month' ? '' : 'month'; draw(); } }, icon('calendar', 16), 'Choisir un mois précis', h('span', { class: 'ck' }, icon(open === 'month' ? 'chevup' : 'chevdown', 14))));
    if (open === 'month') root.append(monthGrid());
    root.append(h('button', { type: 'button', class: 'pit pmore', 'aria-expanded': String(open === 'custom'), onClick: () => { open = open === 'custom' ? '' : 'custom'; draw(); } }, icon('sliders', 16), 'Période personnalisée', h('span', { class: 'ck' }, icon(open === 'custom' ? 'chevup' : 'chevdown', 14))));
    if (open === 'custom') root.append(customPickers());
  }
  draw();
  pop = popover(anchor, root);
}
function periodControl() {
  const { from, to } = S.period, single = from === to, cur = S.today.slice(0, 7);
  const b = h('button', { class: 'pcur', type: 'button', 'aria-haspopup': 'menu', onClick: () => openPeriod(b) }, icon('calendar', 17), periodName(), icon('chevdown', 14));
  const step = (d) => { const m = addMonths(from, d); if (m <= cur) setPeriod(m, m); };
  return h('div', { class: 'pbar2' },
    single ? h('button', { class: 'pstep', type: 'button', 'aria-label': 'Mois précédent', onClick: () => step(-1) }, icon('left', 18)) : null, b,
    single ? h('button', { class: 'pstep', type: 'button', 'aria-label': 'Mois suivant', disabled: from >= cur, onClick: () => step(1) }, icon('right', 18)) : null);
}

// ---------- shell ----------
const app = document.getElementById('app');
let refs = {};

function buildShell() {
  clear(app);
  const nav = h('nav', { class: 'nav' });
  refs.nav = nav;
  const filebox = h('div', { class: 'filebox' });
  refs.filebox = filebox;
  const side = h('aside', { class: 'side' },
    h('div', { class: 'brand' }, h('div', { class: 'logo' }, icon(ED.glyph, 17)), ED.name),
    h('button', { class: 'btn primary', style: { margin: '0 4px 12px', justifyContent: 'center', padding: '10px 14px' }, type: 'button', onClick: () => openTxForm(), title: 'Raccourci : N' }, icon('plus', 17), 'Nouvelle opération', h('kbd', null, 'N')),
    nav, h('div', { class: 'spacer' }), filebox);
  refs.top = h('header', { class: 'top' });
  refs.scroll = h('div', { class: 'scroll' });
  refs.tabbar = h('nav', { class: 'tabbar' });
  app.append(h('div', { class: 'app' }, side, h('main', { class: 'main' }, refs.top, refs.scroll), refs.tabbar));
}

const TABS = ED.tabs;
function openMore() {
  const items = Object.entries(ROUTES).filter(([k]) => !TABS.includes(k));
  const m = modal({ title: 'Menu', body: h('div', { class: 'morelist' }, items.map(([k, r]) => {
    const badge = r.v.badge ? r.v.badge() : 0;
    return h('a', { href: '#/' + k, class: S.route === k ? 'on' : '', onClick: () => m.close() }, icon(r.ic, 20), r.label, badge ? h('span', { class: 'count' }, badge) : null, icon('right', 16));
  }), h('button', { class: 'morelogout', type: 'button', onClick: () => { m.close(); logout(); } }, icon('user', 20), h('span', null, 'Se déconnecter', h('small', null, S.user ? S.user.email : ''))),
  h('div', { class: 'syncline' }, syncText())) });
}
function renderTabbar() {
  clear(refs.tabbar);
  for (const k of TABS) {
    if (k === '+') { refs.tabbar.append(h('button', { class: 'fab', type: 'button', 'aria-label': 'Nouvelle opération', onClick: () => openTxForm() }, icon('plus', 26))); continue; }
    if (k === 'more') {
      const inMore = !TABS.includes(S.route);
      const n = Object.entries(ROUTES).filter(([x]) => !TABS.includes(x)).reduce((a, [, r]) => a + (r.v.badge ? r.v.badge() : 0), 0);
      refs.tabbar.append(h('button', { type: 'button', class: inMore ? 'on' : '', onClick: openMore }, icon('more', 22), h('span', null, 'Plus'), n ? h('i', { class: 'dotn' }, n) : null));
      continue;
    }
    const r = ROUTES[k];
    const badge = r.v.badge ? r.v.badge() : 0;
    refs.tabbar.append(h('a', { href: '#/' + k, class: S.route === k ? 'on' : '' }, icon(r.ic, 22), h('span', null, k === 'dashboard' || k === ED.home ? (isImmo ? 'Bureau' : 'Accueil') : r.label), badge ? h('i', { class: 'dotn' }, badge) : null));
  }
}

function prefSelect(opts, value, onChange, title) {
  const s = h('select', { class: 'prefsel', title, 'aria-label': title }, opts.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}
function ago(iso) {
  if (!iso) return 'jamais';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  return `il y a ${Math.round(s / 3600)} h`;
}
function syncText() {
  const y = S.sync;
  if (!y.online) return [h('span', { class: 'dot-off' }), `Hors ligne${y.pending ? ` · ${y.pending} en attente` : ''}`];
  if (y.pending) return [h('span', { class: 'dot-warn' }), `${y.pending} modification${y.pending > 1 ? 's' : ''} à envoyer…`];
  if (y.error) return [h('span', { class: 'dot-warn' }), `Synchro : ${y.error}`];
  return [h('span', { class: 'dot-ok' }), `Synchronisé ${ago(y.lastSync)}`];
}

function navLink(k, r) {
  const badge = r.v.badge ? r.v.badge() : 0;
  return h('a', { class: S.route === k ? 'on' : '', href: '#/' + k, tabindex: 0 }, icon(r.ic, 18), r.label, badge ? h('span', { class: 'count' }, badge) : null);
}
function renderNav() {
  clear(refs.nav);
  const entries = Object.entries(ROUTES);
  // « À valider » remonte dans les sections principales dès qu'un relevé importé attend une validation
  const isMain = ([k, r]) => r.main || (k === 'imports' && r.v.badge && r.v.badge() > 0);
  const main = entries.filter(isMain).sort((a, b) => (ED.main.indexOf(a[0]) + 99) % 99 - (ED.main.indexOf(b[0]) + 99) % 99), more = entries.filter((e) => !isMain(e));
  for (const [k, r] of main) refs.nav.append(navLink(k, r));
  const open = !!S.navMore || more.some(([k]) => k === S.route);
  const moreBadge = more.reduce((a, [, r]) => a + (r.v.badge ? r.v.badge() : 0), 0);
  const tog = h('button', { type: 'button', class: 'navmore' + (open ? ' open' : ''), 'aria-expanded': String(open), onClick: () => { S.navMore = !open; savePrefs(); renderNav(); } },
    icon('more', 18), 'Plus', moreBadge && !open ? h('span', { class: 'count' }, moreBadge) : null, icon(open ? 'chevup' : 'chevdown', 15));
  if (more.length) refs.nav.append(tog);
  if (open && more.length) refs.nav.append(h('div', { class: 'navsub' }, more.map(([k, r]) => navLink(k, r))));
  // pied du menu : état de la synchro + un seul bouton « compte » (export, apparence, langue, devise, affichage, déconnexion)
  clear(refs.filebox);
  const acct = h('button', { type: 'button', class: 'acctbtn', 'aria-haspopup': 'menu', title: 'Mon compte et réglages rapides', onClick: () => openAccountMenu(acct) },
    h('span', { class: 'av' }, (S.user && S.user.email ? S.user.email[0] : '?').toUpperCase()), h('span', { class: 'em' }, S.user ? S.user.email : ''), icon('more', 16));
  refs.filebox.append(h('div', { class: 'syncline' }, syncText()), acct);
  renderTabbar();
}
function openAccountMenu(anchor) {
  const dark = document.documentElement.dataset.theme === 'dark';
  let pop;
  const item = (ic, label, fn) => h('button', { type: 'button', class: 'menuitem', role: 'menuitem', onClick: () => { pop.close(); fn(); } }, icon(ic, 16), label);
  const content = h('div', { class: 'acctmenu', role: 'menu' },
    h('div', { class: 'menuhead' }, S.user ? S.user.email : ''),
    item('repeat', 'Synchroniser maintenant', () => flush().then(() => toast('Synchronisé'))),
    item('sheet', 'Exporter en Excel', () => exportExcel()),
    item(dark ? 'sun' : 'moon', dark ? 'Mode clair' : 'Mode sombre', () => { S.theme = dark ? 'light' : 'dark'; savePrefs(); applyAppearance(); renderNav(); }),
    item('eye', isSimple() ? 'Affichage complet (tout voir)' : 'Affichage simple', () => setUiMode(isSimple() ? 'complet' : 'simple')),
    h('div', { class: 'menurow' }, prefSelect(LANGS, S.lang || 'fr', (v) => { S.lang = v; savePrefs(); setLang(v); emit(); }, 'Langue'),
      prefSelect(CURRENCIES.map((c) => ({ value: c.code, label: c.sym === c.code ? c.code : `${c.sym} ${c.code}` })), S.displayCur || 'EUR', (v) => { S.displayCur = v; savePrefs(); reload(); }, 'Devise d’affichage')),
    item('sliders', 'Paramètres', () => { location.hash = '#/settings'; }),
    item('user', 'Se déconnecter', () => logout()));
  pop = popover(anchor, content, { up: true });
}
export function setUiMode(m) {
  S.uiMode = m; savePrefs();
  document.documentElement.dataset.ui = isSimple() ? 'simple' : 'complet';
  toast(isSimple() ? 'Affichage simple : l’essentiel d’abord' : 'Affichage complet : tout est visible');
  emit();
}

function renderTop() {
  const r = ROUTES[S.route], meta = r.v.meta ? r.v.meta() : {};
  clear(refs.top);
  const title = h('h1', null, meta.title || r.label, meta.sub && !isSimple() ? h('span', { class: 'sub' }, meta.sub) : null);
  refs.top.append(title);
  if (meta.immoToggle) {
    const pid = S.immoProjet && immoProjets().some((p) => p.id === S.immoProjet) ? S.immoProjet : '';
    refs.top.append(segmented([{ value: 'mine', label: partLabel(pid) }, { value: 'full', label: 'Total (100 %)' }], S.immoView, (v) => { S.immoView = v; savePrefs(); emit(); }));
  }
  if (meta.activity && !isSimple() && ED.activities.length > 1) {   // affichage simple : filtre d'activité dans « Filtres » (Opérations), accueil = vue d'ensemble
    const all = [{ value: 'Tout', label: 'Tout' }, { value: 'Perso', label: 'Perso', dot: 'bg-Perso' }, { value: 'Immobilier', label: 'Immobilier', dot: 'bg-Immobilier' }, { value: 'Bourse', label: 'Bourse', dot: 'bg-Bourse' }]
      .filter((a) => a.value === 'Tout' || a.value === 'Bourse' || ED.activities.includes(a.value));
    const items = meta.activity === 'ops' ? all.filter((a) => a.value !== 'Bourse') : all;     // la bourse n'a pas d'opérations : filtre réservé au tableau de bord
    refs.top.append(segmented(items, items.some((a) => a.value === S.activity) ? S.activity : 'Tout', setActivity));
  }
  if (meta.period !== false) {
    refs.top.append(periodControl());
  }
  refs.top.append(eyeButton({ cls: 'iconbtn top-eye', size: 20 }));   // masquer / afficher les montants (présentation) — sur chaque écran
}

let renderToken = 0, pendingAnim = '';   // animation de la prochaine page (changement d'onglet seulement, pas à chaque mise à jour des données)
function renderView() {
  const st = refs.scroll.scrollTop;
  const mx = document.querySelector('.card.maxed'), mst = mx ? mx.scrollTop : 0;
  clear(refs.scroll);
  const r = ROUTES[S.route];
  try {
    const page = h('div', { class: 'page' + (S.advOpen && S.advOpen[S.route] ? ' show-adv' : '') + (pendingAnim ? ' ' + pendingAnim : '') }, r.v.render());
    pendingAnim = '';
    refs.scroll.append(page);
    const n = isSimple() ? page.querySelectorAll('.adv').length : 0;
    if (n) {
      const open = page.classList.contains('show-adv');
      const lbl = (r.v.advLabel && r.v.advLabel()) || 'l’analyse détaillée';
      page.append(h('button', { type: 'button', class: 'advtoggle', 'aria-expanded': String(open), onClick: () => { S.advOpen = { ...(S.advOpen || {}), [S.route]: !open }; renderView(); } },
        icon(open ? 'chevup' : 'chevdown', 16), open ? `Masquer ${lbl}` : `Afficher ${lbl}`));
    }
  }
  catch (e) { console.error(e); refs.scroll.append(h('div', { class: 'card' }, h('b', null, 'Erreur d’affichage'), h('pre', { style: { whiteSpace: 'pre-wrap' } }, String(e.stack || e)))); }
  refs.scroll.scrollTop = st;
  enhance(refs.scroll);
  const mx2 = document.querySelector('.card.maxed'); if (mx2) mx2.scrollTop = mst;
}
function renderAll() {
  document.documentElement.dataset.ui = isSimple() ? 'simple' : 'complet';
  renderNav(); renderTop(); renderView(); document.title = `${ROUTES[S.route].label} — ${ED.name}`; updateBadge(); }

async function acceptInvitation(code) {
  history.replaceState(null, '', '#/immo');
  const { sb: client } = await import('./supa.js');
  const { data, error } = await client.rpc('accept_invitation', { p_code: code });
  if (error) { toast('Invitation : ' + error.message, 'error'); return; }
  const { pull } = await import('./state.js');
  await pull().catch(() => {});
  S.immoProjet = data.projet_id; savePrefs(); emit();
  toast(`Tu as maintenant accès au projet « ${data.projet} » (lecture seule)`);
}

let started = false;
function route() {
  closeMax();
  const [k0, qs0] = (location.hash || '#/' + ED.home).replace('#/', '').split('?');
  if (k0 === 'invitation') { const code = new URLSearchParams(qs0 || '').get('i'); if (code) { acceptInvitation(code); return; } }
  const [k, qs] = (location.hash || '#/' + ED.home).replace('#/', '').split('?');
  if (isImmo && k === 'loyers') { location.replace('#/finances'); return; }   // ancien écran « Loyers »
  const from = S.route;
  S.route = ROUTES[k] ? k : ED.home;   // route inconnue ou supprimée (anciens liens, notifications) : retour à l'accueil
  { const order = Object.keys(ROUTES), a = order.indexOf(from), b = order.indexOf(S.route); pendingAnim = from === S.route ? '' : !started || a < 0 ? 'pg-up' : b > a ? 'pg-fwd' : 'pg-back'; started = true; }   // glissement façon iPhone : vers la droite si l'onglet est plus à droite
  S.args = Object.fromEntries(new URLSearchParams(qs || ''));
  renderAll();
  refs.scroll.scrollTop = 0;
  const v = ROUTES[S.route].v;
  if (v.onArgs && qs) setTimeout(() => v.onArgs(S.args), 50);
}

function updateBadge() {
  try {
    const n = computeAlerts(S).filter(alertVisible).filter((a) => a.kind === 'bad' || a.kind === 'warn').length;
    if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  } catch { /* ignore */ }
}

// ---------- démarrage ----------
let swReloading = false;
function registerSW() {
  if (!('serviceWorker' in navigator) || location.hostname === 'localhost' && !location.search.includes('sw')) return;
  const hadController = !!navigator.serviceWorker.controller;   // 1re visite : pas de rechargement
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || swReloading) return;
    swReloading = true;
    // nouvelle version : recharger seulement quand aucune saisie n'est en cours
    const tryReload = () => { if (document.querySelector('.app') && !document.querySelector('.overlay')) location.reload(); else setTimeout(tryReload, 5000); };
    tryReload();
  });
}

(async function init() {
  loadPrefs(); applyAppearance(); applyPrivacy(); setLang(S.lang || 'fr');
  document.documentElement.dataset.ui = isSimple() ? 'simple' : 'complet';
  registerSW();
  watchRecovery();
  initLock();   // verrouillage biométrique : l'écran reste masqué tant que Face ID (ou le code) n'a pas été vérifié
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* ignoré */ }   // la session ne doit pas être effacée par le navigateur
  app.append(h('div', { class: 'loading' }, 'Chargement…'));
  let user;
  try { user = await ensureAuth({ offlineOk: true }); }
  catch (e) { clear(app); app.append(h('div', { class: 'loading' }, 'Connexion impossible : ' + e.message)); return; }
  S.user = user;
  clear(app); app.append(h('div', { class: 'loading' }, 'Synchronisation des données…'));
  try { await load(user.id); }
  catch (e) { clear(app); app.append(h('div', { class: 'loading' }, h('div', null, 'Impossible de charger les données : ' + e.message, h('div', { style: { marginTop: '12px', textAlign: 'center' } }, h('button', { class: 'btn', onClick: () => location.reload() }, 'Réessayer'))))); return; }
  buildShell();
  subscribe(renderAll);
  // les tableaux redessinés à l'intérieur d'un écran (filtres…) sont aussi améliorés
  let enhT; new MutationObserver(() => { clearTimeout(enhT); enhT = setTimeout(() => enhance(refs.scroll), 30); }).observe(refs.scroll, { childList: true, subtree: true });
  window.addEventListener('hashchange', route);
  route();
  setTimeout(maybeOfferFaceId, 1500);
  await startSync();
  setInterval(() => { if (document.visibilityState === 'visible') renderNav(); }, 30000);

  window.addEventListener('cockpit:auth-required', async () => {
    toast('Session expirée : reconnecte-toi.', 'error');
    await stopSync(); location.reload();
  });
  sb.auth.onAuthStateChange(async (event) => {
    if (event === 'SIGNED_OUT') { await wipeLocal(); location.replace('/'); }
  });
  // reprise du focus : synchroniser
  let lastFocus = Date.now();
  window.addEventListener('focus', async () => { if (Date.now() - lastFocus > 4000 && !document.querySelector('.overlay')) { try { await reload(); } catch { /* ignore */ } } lastFocus = Date.now(); });
  document.addEventListener('keydown', (e) => {
    const t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'n' && !document.querySelector('.overlay')) { e.preventDefault(); openTxForm(); }
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); togglePrivacy(); }   // P : masquer / afficher les montants
  });
})();
