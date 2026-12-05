// Finance Immo — Locataires : fiches (coordonnées, garant), solde, paiements, documents, messages.
import { h, icon, mad, fmtDate, monthLong } from '../util.js';
import { S, isMine, todayMonth } from '../state.js';
import { modal, empty } from '../ui.js';
import { openMessage, quickSend } from './immo.js';
import { rent, scopeBar, scopeTenants, shortLot, leasePill, statutPill, openLeaseForm, shareDocuments, echeanceActions } from './immo-ui.js';
import { DOC_KINDS } from '../immo-docs.js';

export function meta() { return { title: 'Locataires', sub: 'Fiches, soldes, historique', period: false, immoToggle: false, activity: false }; }
export function badge() { return 0; }

function openFiche(t) {
  const cur = todayMonth();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(cur + '-01T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - i); return d.toISOString().slice(0, 7); }).filter((m) => !t.entree || m >= t.entree.slice(0, 7));
  const docs = S.data.documents.filter((d) => d.tenantId === t.id).sort((a, b) => (a.date < b.date ? 1 : -1));
  const m = modal({ title: t.nom, sub: `${shortLot(t.lot)} · ${t.type || 'Habitation'}`, width: 760, body: [
    h('dl', { class: 'ig-kv' }, h('dt', null, 'Téléphone'), h('dd', null, t.contact || '—'), h('dt', null, 'E-mail'), h('dd', null, t.email || '—'), h('dt', null, 'Garant'), h('dd', null, (t.meta || {}).garant || '—'),
      h('dt', null, 'Bail'), h('dd', null, `${t.entree ? fmtDate(t.entree) : '—'} → ${t.sortie ? fmtDate(t.sortie) : 'en cours'}`), h('dt', null, 'Dépôt de garantie'), h('dd', null, mad(t.caution || 0)),
      h('dt', null, 'Solde'), h('dd', { class: rent.solde(S, t) < -0.5 ? 'neg' : '' }, mad(rent.solde(S, t)))),
    h('h4', { class: 'ig-h4' }, 'Échéances (12 derniers mois)'),
    h('table', { class: 'tbl ig-tbl' }, h('tbody', null, months.map((mo) => { const e = rent.echeance(S, t, mo); return h('tr', null, h('td', null, monthLong(mo)), h('td', { class: 'r num' }, mad(e.paye), h('span', { class: 'sub' }, `sur ${mad(e.du)}`)), h('td', null, statutPill(e.statut)), h('td', { class: 'r' }, echeanceActions(e, { compact: true }))); }))),
    h('h4', { class: 'ig-h4' }, `Documents (${docs.length})`),
    docs.length ? h('table', { class: 'tbl ig-tbl' }, h('tbody', null, docs.slice(0, 20).map((d) => h('tr', null, h('td', null, d.numero), h('td', null, (DOC_KINDS[d.kind] || {}).court), h('td', null, fmtDate(d.date)), h('td', { class: 'r num' }, mad(d.montant)), h('td', { class: 'r' }, h('button', { class: 'btn sm', onClick: () => shareDocuments([d], t) }, icon('download', 14), 'PDF')))))) : h('p', { class: 'muted' }, 'Aucun document émis.'),
    t.note ? [h('h4', { class: 'ig-h4' }, 'Notes et messages'), h('pre', { class: 'ig-msg' }, t.note)] : null],
  footer: [isMine(t) ? h('button', { class: 'btn', onClick: () => { m.close(); openLeaseForm(t); } }, icon('edit', 15), 'Modifier') : null, h('span', { class: 'sp' }),
    isMine(t) ? h('button', { class: 'btn', onClick: () => openMessage(t) }, icon('message', 15), 'Message') : null, h('button', { class: 'btn primary', onClick: () => m.close() }, 'Fermer')] });
}

export function render() {
  const list = scopeTenants().filter((t) => t.statut !== 'archivee').sort((a, b) => (rent.leaseStatus(a, S.today) === 'active' ? -1 : 1) - (rent.leaseStatus(b, S.today) === 'active' ? -1 : 1) || a.nom.localeCompare(b.nom));
  const cur = todayMonth();
  const rows = list.map((t) => {
    const s = rent.solde(S, t), imp = rent.impayes(S, t, 12);
    return h('tr', { class: 'click', onClick: () => openFiche(t) },
      h('td', null, h('b', null, t.nom), h('span', { class: 'sub' }, `${shortLot(t.lot)}${t.contact ? ' · ' + t.contact : ''}${t.email ? ' · ' + t.email : ''}`)),
      h('td', null, leasePill(t)),
      h('td', { class: 'r num ' + (s < -0.5 ? 'neg' : '') }, mad(s), h('span', { class: 'sub' }, imp.length ? `${imp.length} impayé(s)` : 'à jour')),
      h('td', { class: 'r' }, isMine(t) && imp.length ? h('button', { class: 'btn sm', onClick: (ev) => { ev.stopPropagation(); quickSend(t, 'WhatsApp', imp[imp.length - 1].month, imp.reduce((x, e) => x + e.reste, 0)); } }, icon('message', 14), 'Relancer WhatsApp') : null,
        isMine(t) ? h('button', { class: 'btn ghost sm', onClick: (ev) => { ev.stopPropagation(); openMessage(t, { month: cur }); } }, 'Message') : null));
  });
  return [scopeBar(), h('div', { class: 'row-actions', style: { marginBottom: '12px' } }, h('button', { class: 'btn primary', onClick: () => openLeaseForm() }, icon('plus', 16), 'Nouveau locataire (location)')),
    h('section', { class: 'card' }, list.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl' }, h('thead', null, h('tr', null, h('th', null, 'Locataire'), h('th', null, 'Location'), h('th', { class: 'r' }, 'Solde'), h('th', null, ''))), h('tbody', null, rows)))
      : empty('Aucun locataire', 'Un locataire est créé avec sa location (bail).'))];
}
