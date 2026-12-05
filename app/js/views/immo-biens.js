// Finance Immo — Biens : immeubles (projets) → lots, propriétaires et quotes-parts, partage, capital.
import { h, icon, mad } from '../util.js';
import { S, isMine, immoProjets, partOf, membershipOf } from '../state.js';
import { empty } from '../ui.js';
import { openProjet, openLot, openShare, associatesCard, capitalCard, insightsCard } from './immo.js';
import { associatesOf } from '../immo-calc.js';
import { assocOpts } from '../state.js';
import { rent, scopeBar, inScope, shortLot, openLeaseForm } from './immo-ui.js';

export function meta() { return { title: 'Biens', sub: 'Immeubles, lots et quotes-parts', period: false, immoToggle: true, activity: false }; }
export function badge() { return 0; }

function projetCard(p) {
  const mine = isMine(p);
  const lots = S.lots.filter((l) => l.projetId === p.id);
  const cur = S.today;
  const rows = lots.map((l) => {
    const t = S.data.tenants.find((x) => x.lot === l.nom && rent.isActive(x, cur));
    return h('tr', null, h('td', { class: 'num' }, l.code || ''), h('td', null, h('b', null, shortLot(l.nom))), h('td', { class: 'r num' }, mad(l.loyer || 0)),
      h('td', null, t ? [t.nom, h('span', { class: 'sub' }, `${mad(rent.echeance(S, t, cur.slice(0, 7)).loyer)} / mois`)] : h('span', { class: 'pill mute' }, 'Vacant')),
      h('td', { class: 'r' }, mine ? h('div', { class: 'row-actions' }, h('button', { class: 'btn sm', onClick: () => openLot(l) }, icon('edit', 14)), !t ? h('button', { class: 'btn primary sm', onClick: () => openLeaseForm({}, { lot: l.nom }) }, icon('key', 14), 'Louer') : null) : null));
  });
  let owners = [];
  try { owners = associatesOf(S, p, assocOpts(p)); } catch { owners = []; }
  const val = p.meta && p.meta.valeur ? Number(p.meta.valeur) : null;
  const occ = lots.filter((l) => S.data.tenants.some((t) => t.lot === l.nom && rent.isActive(t, cur))).length;
  return h('section', { class: 'card ig-bien' },
    h('header', null, h('h2', null, p.nom), h('div', { class: 'sub' }, `${lots.length} lot(s) · ${occ} loué(s) · ma part ${Math.round(partOf(p.id) * 100)} %${val ? ' · valeur ' + mad(val) : ''}${mine ? '' : ' · partagé avec moi (lecture seule)'}`),
      mine ? h('div', { class: 'right row-actions' }, h('button', { class: 'btn sm', onClick: () => openLot({ projetId: p.id }) }, icon('plus', 14), 'Lot'), h('button', { class: 'btn sm', onClick: () => openShare(p) }, icon('user', 14), 'Partager'), h('button', { class: 'btn sm', onClick: () => openProjet(p) }, icon('edit', 14), 'Modifier')) : null),
    owners.length ? h('div', { class: 'ig-owners' }, h('strong', null, 'Propriétaires : '), owners.map((a) => h('span', { class: 'pill info' }, `${a.nom}${a.mine ? ' (moi)' : ''} ${Math.round((a.part || 0) * 1000) / 10} %`))) : null,
    lots.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Code'), h('th', null, 'Lot'), h('th', { class: 'r' }, 'Loyer réf.'), h('th', null, 'Location en cours'), h('th', null, ''))), h('tbody', null, rows)))
      : empty('Aucun lot', 'Ajoutez les lots de cet immeuble (appartements, locaux, parkings).'));
}

export function render() {
  const list = immoProjets().filter((p) => inScope(p.id));
  if (!immoProjets().length) return [h('div', { class: 'card welcome' }, h('h2', null, 'Ajoutez votre premier bien'), h('p', null, 'Un bien (immeuble) regroupe des lots. Indiquez votre quote-part : tous les chiffres peuvent s’afficher pour votre part ou à 100 %.'), h('button', { class: 'btn primary lg', onClick: () => openProjet() }, icon('plus', 16), 'Nouveau bien'))];
  return [scopeBar(), h('div', { class: 'row-actions', style: { marginBottom: '12px' } }, h('button', { class: 'btn primary', onClick: () => openProjet() }, icon('plus', 16), 'Nouveau bien')),
    ...list.map(projetCard),
    ...list.filter(isMine).map((p) => associatesCard(p)), ...list.map((p) => capitalCard(p)), ...list.map((p) => insightsCard(p))];
}
export { membershipOf };
