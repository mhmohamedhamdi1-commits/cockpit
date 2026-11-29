// Accueil de Finance Pro : vue d'ensemble des projets — patrimoine global (lecture seule), immobilier, entreprise, bourse,
// ce qu'il faut faire, le conseil du moment et les actualités qui te concernent. Chaque bloc mène à son écran.
import { h, icon, eur, mad, pct, sum, fmtDate, monthLong } from '../util.js';
import { S, emit, ops, action, immoProjets, entreprises } from '../state.js';
import * as core from '../core.js';
import { netWorthParts, portfolioNow, ensureQuotes, M } from '../market.js';
import { openTxForm } from '../txform.js';
import { alertVisible, ED, appUrl } from '../edition.js';
import { topAction } from './reco.js';
import { N, loadNews, personalKeywords, enabledCategories } from './news.js';
import { forYou, ago } from '../actus.js';

export function meta() { return { title: 'Accueil', period: false, immoToggle: false }; }
export function badge() { try { return alerts().filter((a) => a.kind === 'bad' || a.kind === 'warn').length; } catch { return 0; } }

function alerts() {
  return core.computeAlerts(S).filter(alertVisible).map((a) => (a.action ? { ...a, act: async () => { await ops([action(a.action.key, { month: a.action.month, activites: ED.activities })], 'Opérations récurrentes ajoutées'); } } : a));
}
const sg = (v, f = eur) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${f(Math.abs(v))}`;
const tile = (href, ic, title, value, lines, cls = '') => h('a', { class: 'card protile ' + cls, href },
  h('div', { class: 't' }, icon(ic, 16), title, icon('right', 14)), h('div', { class: 'v num' }, value), h('div', { class: 'd' }, lines));

function immoTile() {
  const projets = immoProjets();
  if (!projets.length) return tile('#/immo', 'building', 'Immobilier', '—', [h('span', null, 'Ajoute ton premier projet')]);
  const cur = S.today.slice(0, 7);
  let expected = 0, paid = 0;
  for (const lot of S.lots) { const c = core.rentCell(S, lot.nom, cur); expected += c.expected || 0; paid += Math.min(c.paid || 0, c.expected || c.paid || 0); }
  const occ = S.lots.length ? core.activeTenants(S).length / S.lots.length : null;
  const late = core.computeAlerts(S).find((a) => a.id === 'loyers_retard');
  return tile('#/immo', 'building', 'Immobilier', `${mad(paid)} / ${mad(expected)}`,
    [h('span', null, `loyers de ${monthLong(cur).split(' ')[0]}`), occ != null ? h('span', { class: 'delta ' + (occ >= 0.95 ? 'good' : 'flat') }, `${pct(Math.min(1, occ))} loués`) : null,
      late ? h('span', { class: 'delta bad' }, late.title) : h('span', { class: 'delta good' }, 'aucun retard')]);
}
function entrepriseTile() {
  const ents = entreprises();
  if (!ents.length) return tile('#/entreprise', 'brief', 'Entreprise', '—', [h('span', null, 'Crée ton entreprise pour suivre factures et déclarations')]);
  const y = S.today.slice(0, 4);
  const ca = sum(S.data.tx.filter((t) => t.activite === 'Entreprise' && t.sens === 'Revenu' && t.nature === 'Courant' && t.date.startsWith(y)), (t) => t.montantEur);
  const pending = S.data.invoices.filter((i) => i.statut === 'Envoyée');
  const due = sum(pending, (i) => Number(i.ttc || i.ht || 0));
  const toSend = S.data.invoices.filter((i) => i.statut === 'Planifiée' && i.periode <= S.today.slice(0, 7)).length;
  return tile('#/entreprise', 'brief', 'Entreprise', eur(ca), [h('span', null, `chiffre d’affaires ${y}`),
    pending.length ? h('span', { class: 'delta flat' }, `${eur(due)} à encaisser`) : null, toSend ? h('span', { class: 'delta bad' }, `${toSend} facture${toSend > 1 ? 's' : ''} à envoyer`) : null]);
}
function bourseTile() {
  ensureQuotes();
  const pf = portfolioNow();
  if (!pf.open.length) return tile('#/bourse', 'trend', 'Bourse', '—', [h('span', null, 'Ajoute tes ordres pour suivre ton portefeuille')]);
  const day = sum(pf.open.filter((p) => p.value != null && p.change != null), (p) => p.value - p.value / (1 + p.change));
  return tile('#/bourse', 'trend', 'Bourse', eur(pf.total.value), [h('span', { class: 'delta ' + (day >= 0 ? 'good' : 'bad') }, `${sg(day)} aujourd’hui`),
    h('span', { class: 'delta ' + (pf.total.latent >= 0 ? 'good' : 'bad') }, `${sg(pf.total.latent)} latent`), M.loading ? h('span', { class: 'muted' }, 'mise à jour des cours…') : null]);
}

export function render() {
  const nw = netWorthParts();
  const hr = new Date().getHours();
  const act = (ic, label, onClick, href) => { const inner = [h('span', { class: 'circ' }, icon(ic, 24)), h('span', null, label)]; return href ? h('a', { class: 'hero-act', href }, inner) : h('button', { type: 'button', class: 'hero-act', onClick }, inner); };
  const hero = h('div', { class: 'hero' },
    h('div', { class: 'hero-top' }, h('span', { class: 'hero-hello' }, `${hr < 18 ? 'Bonjour' : 'Bonsoir'}${S.P.nom ? ' ' + S.P.nom : ''}`)),
    h('div', { class: 'hero-label' }, 'Patrimoine global'),
    h('div', { class: 'hero-amount num' }, eur(nw.global)),
    h('div', { class: 'hero-sub' }, `Immobilier (ma part) ${eur(nw.immo)} · Bourse ${eur(nw.bourse)} · Comptes ${eur(nw.comptes)}`),
    h('div', { class: 'hero-actions' },
      act('plus', 'Nouvelle opération', () => openTxForm()),
      act('trend', 'Bourse', null, '#/bourse'),
      act('bulb', 'Conseils', null, '#/reco')));

  // l'immobilier se gère dans Finance Immo : tuile de lien vers l'application
  const immoLink = h('a', { class: 'card protile', href: appUrl('immo'), target: '_blank', rel: 'noopener' }, h('div', { class: 't' }, icon('building', 16), 'Immobilier', icon('link', 14)),
    h('div', { class: 'v num' }, eur(nw.immo)), h('div', { class: 'd' }, h('span', null, 'ma part · gestion dans Finance Immo')));
  const tiles = h('div', { class: 'protiles' }, entrepriseTile(), bourseTile(), immoLink);

  const list = alerts().slice(0, 6);
  const t = topAction();
  if (t) list.push({ kind: t.kind === 'bad' ? 'warn' : t.kind, ic: 'bulb', title: t.titre, sub: t.texte.length > 150 ? t.texte.slice(0, 147).replace(/\s\S*$/, '') + '…' : t.texte, label: 'Mon plan', go: '#/reco' });
  const todo = h('div', { class: 'card todo' }, h('header', null, h('h2', null, 'À faire')),
    list.length ? h('div', { class: 'alerts' }, list.map((a) => h('div', { class: 'alert ' + a.kind }, h('div', { class: 'ic' }, icon(a.ic || 'info', 17)), h('div', { class: 'tx' }, a.title, a.sub ? h('small', null, a.sub) : null),
      a.label ? h('button', { class: 'btn sm', onClick: () => (a.act ? a.act() : (location.hash = a.go)) }, a.label) : null)))
      : h('div', { class: 'alert good' }, h('div', { class: 'ic' }, icon('check', 17)), h('div', { class: 'tx' }, 'Tout est à jour', h('small', null, 'Aucun loyer en retard, aucune facture ni échéance en attente.'))));

  setTimeout(() => { if (!N.items.length && !N.loading) loadNews().then(() => { if (S.route === 'dashboard') emit(); }); }, 0);
  const mine = N.items.length ? forYou(N.items, personalKeywords(), { n: 4, categories: enabledCategories() }) : [];
  const news = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Actualités pour toi'), h('div', { class: 'right' }, h('a', { class: 'btn sm ghost', href: '#/news' }, 'Tout voir', icon('right', 14)))),
    mine.length ? h('div', { class: 'reco-news' }, mine.map((n) => h('a', { href: n.lien, target: '_blank', rel: 'noopener' }, h('b', null, n.titre), h('small', null, `${n.source} · ${ago(n.publie)}`))))
      : h('div', { class: 'note' }, N.loading ? 'Chargement…' : 'Les actualités arrivent chaque matin.'));

  return [hero, tiles, todo, news];
}
