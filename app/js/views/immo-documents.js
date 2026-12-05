// Finance Immo — Documents : archive numérotée des documents émis (avis, reçus, quittances, factures, relances,
// révisions, régularisations), filtres, téléchargement groupé, renvoi.
import { h, icon, mad, fmtDate } from '../util.js';
import { S, isMine, ops, del, emit } from '../state.js';
import { segmented, empty, confirmBox } from '../ui.js';
import { DOC_KINDS } from '../immo-docs.js';
import { scopeBar, inScope, shortLot, shareDocuments } from './immo-ui.js';

const V = { kind: '', q: '', sel: new Set() };
export function meta() { return { title: 'Documents', sub: 'Tous les documents émis, numérotés', period: false, immoToggle: false, activity: false }; }
export function badge() { return 0; }

export function render() {
  const all = (S.data.documents || []).filter((d) => inScope(d.projetId)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : String(b.numero).localeCompare(String(a.numero))));
  const q = V.q.trim().toLowerCase();
  const list = all.filter((d) => (!V.kind || d.kind === V.kind) && (!q || `${d.tenant} ${d.lot} ${d.numero}`.toLowerCase().includes(q)));
  const kinds = [{ value: '', label: `Tous (${all.length})` }, ...Object.entries(DOC_KINDS).filter(([k]) => all.some((d) => d.kind === k)).map(([k, v]) => ({ value: k, label: `${v.court.charAt(0).toUpperCase() + v.court.slice(1)}s (${all.filter((d) => d.kind === k).length})` }))];
  const search = h('input', { type: 'search', placeholder: 'Locataire, lot ou numéro', value: V.q, class: 'ig-search', onInput: (e) => { V.q = e.target.value; clearTimeout(V.t); V.t = setTimeout(emit, 250); } });
  const chosen = list.filter((d) => V.sel.has(d.id));
  const rows = list.slice(0, 300).map((d) => h('tr', null,
    h('td', null, h('input', { type: 'checkbox', checked: V.sel.has(d.id), onChange: (e) => { if (e.target.checked) V.sel.add(d.id); else V.sel.delete(d.id); emit(); } })),
    h('td', null, h('b', null, d.numero || '…'), h('span', { class: 'sub' }, (DOC_KINDS[d.kind] || {}).court)),
    h('td', null, d.tenant, h('span', { class: 'sub' }, `${shortLot(d.lot)}${d.periode ? ' · ' + d.periode : ''}`)),
    h('td', null, fmtDate(d.date), (d.envois || []).length ? h('span', { class: 'sub' }, `envoyé (${d.envois.map((x) => x.canal).join(', ')})`) : h('span', { class: 'sub' }, 'non envoyé')),
    h('td', { class: 'r num' }, mad(d.montant)),
    h('td', { class: 'r' }, h('div', { class: 'row-actions' }, h('button', { class: 'btn sm', onClick: () => shareDocuments([d]) }, icon('send', 14), 'PDF / envoyer'),
      isMine(d) ? h('button', { class: 'btn ghost sm', onClick: async () => { if (await confirmBox(`Supprimer le document ${d.numero} ? Son numéro ne sera pas réutilisé.`, { ok: 'Supprimer', danger: true })) ops([del('document', d.id)], 'Document supprimé'); } }, icon('trash', 14)) : null))));
  return [scopeBar(), h('div', { class: 'row-actions ig-bulk' }, segmented(kinds, V.kind, (v) => { V.kind = v; emit(); }, 'sm'), search,
      chosen.length ? h('button', { class: 'btn primary sm', onClick: () => shareDocuments(chosen) }, icon('download', 14), `Télécharger la sélection (${chosen.length})`) : null),
    h('section', { class: 'card' }, list.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl' }, h('thead', null, h('tr', null, ...['', 'Numéro', 'Locataire', 'Date', 'Montant', ''].map((x, i) => h('th', { class: i === 4 ? 'r' : '' }, x)))), h('tbody', null, rows)))
      : empty('Aucun document', 'Les avis d’échéance, quittances, reçus, factures et relances que vous émettez sont archivés ici avec leur numéro.'))];
}
