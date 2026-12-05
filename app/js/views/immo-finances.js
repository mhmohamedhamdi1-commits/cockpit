// Finance Immo — Finances : échéances (encaissements, avis, reçus, quittances), revenus et dépenses, relances,
// dépôts de garantie, bilan.
import { h, icon, mad, eur, monthLong, addMonths, fmtDate, sum } from '../util.js';
import { S, isMine, ops, todayMonth, emit } from '../state.js';
import { segmented, empty, modal, field, select, toast } from '../ui.js';
import { openTxForm } from '../txform.js';
import { roleOf } from '../roles.js';
import { amountEl } from './common.js';
import { rent, scopeBar, scopeTenants, inScope, shortLot, statutPill, echeanceActions, openPayment, issueDocument, shareDocuments, issueAndShare, projetIdOf, payTxsFor } from './immo-ui.js';
import { RELANCE_LABELS } from '../immo-rent.js';

const V = { tab: 'echeances', month: null, filtre: 'tous' };
export function meta() { return { title: 'Finances', sub: 'Loyers, encaissements, documents, relances', period: false, immoToggle: false, activity: false }; }
export function badge() { try { return scopeTenants().filter((t) => t.statut !== 'archivee').reduce((n, t) => n + rent.impayes(S, t, 3).length, 0); } catch { return 0; } }
export function onArgs(a) { if (a.tab && a.tab !== V.tab) { V.tab = a.tab; emit(); } }

const toMad = (t) => (t.devise === 'MAD' ? t.montant : t.montantEur / S.P.taux);

function tabEcheances() {
  const month = V.month || todayMonth();
  const all = rent.echeancesDuMois(S, scopeTenants(), month);
  const list = all.filter((e) => V.filtre === 'tous' || (V.filtre === 'impayes' ? ['retard', 'partiel', 'attente'].includes(e.statut) : e.statut === 'paye'));
  const tot = { du: sum(all, (e) => e.du), paye: sum(all, (e) => e.paye), reste: sum(all.filter((e) => e.statut !== 'perdu'), (e) => e.reste) };
  const nav = h('div', { class: 'ig-monthnav' },
    h('button', { class: 'btn sm', onClick: () => { V.month = addMonths(month, -1); emit(); } }, icon('left', 14)), h('b', null, monthLong(month)), h('button', { class: 'btn sm', onClick: () => { V.month = addMonths(month, 1); emit(); } }, icon('right', 14)),
    month !== todayMonth() ? h('button', { class: 'btn ghost sm', onClick: () => { V.month = null; emit(); } }, 'Ce mois') : null,
    h('span', { class: 'sp' }), segmented([{ value: 'tous', label: 'Toutes' }, { value: 'impayes', label: 'À encaisser' }, { value: 'payes', label: 'Payées' }], V.filtre, (v) => { V.filtre = v; emit(); }, 'sm'));
  const unpaid = all.filter((e) => e.reste > 0 && e.statut !== 'perdu' && isMine(e.ten)), paid = all.filter((e) => e.statut === 'paye');
  const bulk = h('div', { class: 'row-actions ig-bulk' },
    unpaid.length ? h('button', { class: 'btn primary sm', onClick: () => openBulkPay(unpaid, month) }, icon('check', 14), `Encaisser plusieurs (${unpaid.length})`) : null,
    unpaid.length ? h('button', { class: 'btn sm', onClick: () => bulkDocs('avis', unpaid) }, icon('file', 14), `Avis d’échéance du mois (${unpaid.length})`) : null,
    paid.length ? h('button', { class: 'btn sm', onClick: () => bulkDocs('quittance', paid) }, icon('download', 14), `Quittances du mois (${paid.length})`) : null);
  return [h('section', { class: 'card' }, nav,
    h('div', { class: 'ig-sum num' }, `Dû ${mad(tot.du)} · encaissé ${mad(tot.paye)} · reste ${mad(tot.reste)} · ≈ ${eur(tot.reste * S.P.taux)}`), bulk,
    list.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl stack' }, h('thead', null, h('tr', null, ...['Locataire · lot', 'Échéance', 'Dû', 'Payé', 'Statut', ''].map((x, i) => h('th', { class: i === 2 || i === 3 ? 'r' : '' }, x)))),
      h('tbody', null, list.map((e) => h('tr', null,
        h('td', null, h('b', null, e.ten.nom), h('span', { class: 'sub' }, shortLot(e.ten.lot))),
        h('td', null, fmtDate(e.dueDate), e.joursRetard ? h('span', { class: 'sub neg' }, `${e.joursRetard} j de retard`) : null),
        h('td', { class: 'r num' }, mad(e.du), h('span', { class: 'sub' }, e.chargesFixes ? `loyer ${mad(e.loyerDu)}${e.chargesDu ? ' + charges ' + mad(e.chargesDu) : ''}` : `loyer${e.chargesPaye ? ' · charges réglées ' + mad(e.chargesPaye) : e.chargesDu ? ' · charges selon facture' : ''}`)),
        h('td', { class: 'r num' }, mad(e.paye), e.reste > 0 && e.paye > 0 ? h('span', { class: 'sub' }, `reste ${mad(e.reste)}`) : null),
        h('td', null, statutPill(e.statut)), h('td', { class: 'r' }, echeanceActions(e)))))))
      : empty('Aucune échéance', 'Créez des locations (Locations › Nouvelle location) : leurs échéances apparaissent ici chaque mois.'))];
}

function openBulkPay(rows, month) {
  const sel = rows.map((e) => ({ e, on: true }));
  const date = h('input', { type: 'date', value: S.today });
  const moyen = select(['Espèces', 'Virement', 'Chèque', 'Versement', 'Autre'].map((x) => ({ value: x, label: x })), 'Espèces');
  const totalEl = h('b', { class: 'num' });
  const upd = () => { totalEl.textContent = mad(sum(sel.filter((x) => x.on), (x) => x.e.reste)); };
  const list = h('table', { class: 'tbl' }, h('tbody', null, sel.map((x) => { const cb = h('input', { type: 'checkbox', checked: true }); cb.addEventListener('change', () => { x.on = cb.checked; upd(); });
    return h('tr', null, h('td', { style: { width: '30px' } }, cb), h('td', null, x.e.ten.nom, h('span', { class: 'sub' }, shortLot(x.e.ten.lot))), h('td', { class: 'r num' }, mad(x.e.reste))); })));
  upd();
  const go = async () => {
    const ops_ = sel.filter((x) => x.on).flatMap((x) => payTxsFor(x.e, x.e.reste, date.value, moyen.value));
    if (!ops_.length) return;
    if (await ops(ops_, `${sel.filter((x) => x.on).length} échéance(s) encaissée(s)`)) m.close();
  };
  const m = modal({ title: `Encaisser les loyers de ${monthLong(month)}`, sub: 'Décochez ceux qui ne sont pas encore arrivés', width: 520,
    body: [list, h('div', { class: 'grid2' }, field('Date d’encaissement', date), field('Moyen', moyen))],
    footer: [h('span', null, 'Total : ', totalEl), h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary lg', onClick: go }, icon('check', 17), 'Encaisser')] });
}

async function bulkDocs(kind, rows) {
  const docs = [];
  for (const e of rows.filter((x) => isMine(x.ten))) { const d = await issueDocument(kind, { e, ten: e.ten }); if (d) docs.push(d); }
  if (docs.length) await shareDocuments(docs);
}

function tabOperations() {
  const list = S.data.tx.filter((t) => t.activite === 'Immobilier' && inScope(t.projetId)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 150);
  const rev = sum(list.filter((t) => t.sens === 'Revenu'), toMad), dep = sum(list.filter((t) => t.sens === 'Dépense'), toMad);
  return [h('div', { class: 'row-actions', style: { marginBottom: '12px' } },
      h('button', { class: 'btn primary', onClick: () => openTxForm({ activite: 'Immobilier', sens: 'Revenu', devise: 'MAD' }) }, icon('plus', 16), 'Revenu'),
      h('button', { class: 'btn', onClick: () => openTxForm({ activite: 'Immobilier', sens: 'Dépense', devise: 'MAD' }) }, icon('dash', 16), 'Dépense'),
      h('a', { class: 'btn ghost', href: '#/ops' }, 'Toutes les opérations')),
    h('section', { class: 'card' }, h('div', { class: 'ig-sum num' }, `${list.length} dernières opérations · revenus ${mad(rev)} · dépenses ${mad(dep)}`),
      list.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl' }, h('tbody', null, list.map((t) => h('tr', { class: 'click', onClick: () => openTxForm(t) },
        h('td', null, fmtDate(t.date)), h('td', null, h('b', null, t.libelle || t.categorie), h('span', { class: 'sub' }, `${t.categorie}${t.lot ? ' · ' + shortLot(t.lot) : ''}${t.tiers ? ' · ' + t.tiers : ''}`)), h('td', { class: 'r' }, amountEl(t)))))))
        : empty('Aucune opération', 'Les paiements de loyers, charges et dépenses de vos biens apparaissent ici.'))];
}

function tabRelances() {
  const items = scopeTenants().filter((t) => t.statut !== 'archivee').flatMap((t) => rent.impayes(S, t, 12)).sort((a, b) => b.joursRetard - a.joursRetard);
  return [h('section', { class: 'card' }, h('header', null, h('h2', null, `Impayés à relancer (${items.length})`), h('div', { class: 'sub' }, 'Niveau proposé selon le retard : rappel amiable, relance (15 j), mise en demeure (30 j)')),
    items.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl' }, h('tbody', null, items.map((e) => { const lv = rent.relanceLevel(e.joursRetard);
      return h('tr', null, h('td', null, h('b', null, e.ten.nom), h('span', { class: 'sub' }, `${shortLot(e.ten.lot)} · ${monthLong(e.month)}`)), h('td', { class: 'r num' }, mad(e.reste), h('span', { class: 'sub neg' }, `${e.joursRetard} j de retard`)),
        h('td', null, h('span', { class: 'pill ' + (lv === 3 ? 'bad' : lv === 2 ? 'warn' : 'info') }, RELANCE_LABELS[lv])),
        h('td', { class: 'r' }, isMine(e.ten) ? h('div', { class: 'row-actions' }, h('button', { class: 'btn primary sm', onClick: () => issueAndShare('relance', { e, ten: e.ten, niveau: lv }) }, icon('send', 14), `Envoyer (${RELANCE_LABELS[lv].toLowerCase()})`), h('button', { class: 'btn sm', onClick: () => openPayment(e) }, icon('check', 14), 'Encaisser')) : null)); }))))
      : empty('Aucun impayé', 'Tous vos locataires sont à jour.'))];
}

function tabCautions() {
  const tens = scopeTenants().filter((t) => t.statut !== 'archivee' && (Number(t.caution) || 0) > 0);
  const rows = tens.map((t) => {
    const mv = S.data.tx.filter((x) => x.activite === 'Immobilier' && (x.tiers === t.nom || x.lot === t.lot) && ['caution_in', 'caution_out'].includes(roleOf(x)));
    const recu = sum(mv.filter((x) => roleOf(x) === 'caution_in'), toMad), rendu = sum(mv.filter((x) => roleOf(x) === 'caution_out'), toMad);
    return h('tr', null, h('td', null, h('b', null, t.nom), h('span', { class: 'sub' }, shortLot(t.lot))), h('td', { class: 'r num' }, mad(t.caution)), h('td', { class: 'r num' }, mad(recu)), h('td', { class: 'r num' }, mad(rendu)), h('td', { class: 'r num' }, mad(recu - rendu)),
      h('td', { class: 'r' }, isMine(t) && recu < t.caution ? h('button', { class: 'btn sm', onClick: () => openTxForm({ activite: 'Immobilier', sens: 'Revenu', devise: 'MAD', categorie: 'Caution reçue', montant: t.caution - recu, tiers: t.nom, lot: t.lot, libelle: `Dépôt de garantie — ${t.nom}` }) }, 'Encaisser le dépôt') : null));
  });
  return [h('section', { class: 'card' }, h('header', null, h('h2', null, 'Dépôts de garantie'), h('div', { class: 'sub' }, 'Montant prévu au bail, encaissé, restitué, détenu')),
    rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl' }, h('thead', null, h('tr', null, ...['Locataire', 'Prévu', 'Encaissé', 'Restitué', 'Détenu', ''].map((x, i) => h('th', { class: i && i < 5 ? 'r' : '' }, x)))), h('tbody', null, rows))) : empty('Aucun dépôt', 'Indiquez le dépôt de garantie dans chaque location.'))];
}

export function render() {
  const tabs = segmented([{ value: 'echeances', label: 'Échéances' }, { value: 'operations', label: 'Revenus et dépenses' }, { value: 'relances', label: `Relances${badge() ? ' (' + badge() + ')' : ''}` }, { value: 'cautions', label: 'Dépôts de garantie' }, { value: 'bilan', label: 'Bilan' }], V.tab, (v) => { if (v === 'bilan') { location.hash = '#/report'; return; } V.tab = v; emit(); }, 'ig-tabs');
  const body = { echeances: tabEcheances, operations: tabOperations, relances: tabRelances, cautions: tabCautions }[V.tab]?.() ?? tabEcheances();
  return [scopeBar(), tabs, ...body];
}
export { toast, projetIdOf };
