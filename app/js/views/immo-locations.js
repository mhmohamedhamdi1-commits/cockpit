// Finance Immo — Locations (baux) : en cours, à venir, terminées, archivées ; création, avenant, fin, révision.
import { h, icon, mad, fmtDate } from '../util.js';
import { S, isMine, ops, upsert, emit } from '../state.js';
import { segmented, empty, confirmBox } from '../ui.js';
import { rent, scopeBar, scopeTenants, shortLot, leasePill, openLeaseForm, openEndLease, openRevision, issueAndShare, projetNom, projetIdOf } from './immo-ui.js';

const V = { filtre: 'active' };
export function meta() { return { title: 'Locations', sub: 'Vos baux', period: false, immoToggle: false, activity: false }; }
export function badge() { return 0; }

export function render() {
  const all = scopeTenants();
  const by = (st) => all.filter((t) => { const s = rent.leaseStatus(t, S.today); return st === 'active' ? s === 'active' || s === 'future' : s === st; });
  const list = by(V.filtre).sort((a, b) => String(a.lot).localeCompare(String(b.lot)));
  const seg = segmented([{ value: 'active', label: `En cours (${by('active').length})` }, { value: 'terminee', label: `Terminées (${by('terminee').length})` }, { value: 'archivee', label: `Archivées (${by('archivee').length})` }], V.filtre, (v) => { V.filtre = v; emit(); }, 'sm');
  const cur = S.today.slice(0, 7);
  const rows = list.map((t) => {
    const e = rent.echeance(S, t, cur), sold = rent.solde(S, t), rv = rent.revisionDue(t, S.today), mine = isMine(t);
    return h('tr', null,
      h('td', null, h('b', null, t.nom), h('span', { class: 'sub' }, `${shortLot(t.lot)}${projetNom(projetIdOf(t)) ? ' · ' + projetNom(projetIdOf(t)) : ''} · ${t.type || 'Habitation'}`)),
      h('td', null, `${t.entree ? fmtDate(t.entree) : '—'} → ${t.sortie ? fmtDate(t.sortie) : 'en cours'}`, h('span', { class: 'sub' }, `${t.periodicite || 'Mensuel'}${t.jourPaiement ? ' · avant le ' + t.jourPaiement : ''}`)),
      h('td', { class: 'r num' }, mad(e.loyer), h('span', { class: 'sub' }, `+ ${mad(e.charges + rent.extrasOf(t).reduce((s, l) => s + l.montant, 0))} charges`)),
      h('td', { class: 'r num ' + (sold < -0.5 ? 'neg' : '') }, mad(sold), h('span', { class: 'sub' }, sold < -0.5 ? 'dû par le locataire' : 'à jour')),
      h('td', null, leasePill(t), rv && (rv.due || rv.bientot) ? h('span', { class: 'pill warn' }, `révision ${rv.due ? 'due' : 'le ' + fmtDate(rv.date)}`) : null),
      h('td', { class: 'r' }, mine ? h('div', { class: 'row-actions' },
        h('button', { class: 'btn sm', onClick: () => openLeaseForm(t) }, icon('edit', 14), 'Modifier'),
        rent.leaseStatus(t, S.today) === 'active' ? [h('button', { class: 'btn sm', onClick: () => openRevision(t) }, icon('percent', 14), 'Réviser'), h('button', { class: 'btn sm', onClick: () => issueAndShare('facture', { e, ten: t }) }, icon('file', 14), 'Facture'), h('button', { class: 'btn sm', onClick: () => openEndLease(t) }, 'Terminer')] : null,
        rent.leaseStatus(t, S.today) === 'terminee' ? h('button', { class: 'btn ghost sm', onClick: async () => { if (await confirmBox(`Archiver la location de ${t.nom} ? Elle n'apparaîtra plus dans les échéances (l'historique est conservé).`, { ok: 'Archiver' })) ops([upsert('tenant', { ...t, statut: 'archivee' })], 'Location archivée'); } }, 'Archiver') : null,
        V.filtre === 'archivee' ? h('button', { class: 'btn ghost sm', onClick: () => ops([upsert('tenant', { ...t, statut: t.sortie && t.sortie < S.today ? 'terminee' : 'active' })], 'Location désarchivée') }, 'Désarchiver') : null) : null));
  });
  return [scopeBar(), h('div', { class: 'row-actions', style: { marginBottom: '12px', justifyContent: 'space-between' } }, seg, h('button', { class: 'btn primary', onClick: () => openLeaseForm() }, icon('plus', 16), 'Nouvelle location')),
    h('section', { class: 'card' }, list.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl' }, h('thead', null, h('tr', null, ...['Locataire · lot', 'Période', 'Loyer', 'Solde', 'Statut', ''].map((x, i) => h('th', { class: i === 2 || i === 3 ? 'r' : '' }, x)))), h('tbody', null, rows)))
      : empty('Aucune location', V.filtre === 'active' ? 'Créez une location : lot, locataire, loyer, charges, dépôt de garantie, échéancier.' : 'Rien ici pour l’instant.'))];
}
