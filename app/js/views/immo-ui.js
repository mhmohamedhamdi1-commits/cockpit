// Finance Immo — briques communes de la gestion locative : périmètre (projet), statuts, paiements, documents PDF,
// formulaires de location (bail), fin de bail, révision. Utilisées par les écrans Bureau, Biens, Locations,
// Locataires, Finances, Documents et Outils.
import { h, icon, mad, eur, monthLong, addMonths, fmtDate, sum } from '../util.js';
import { S, ops, upsert, todayMonth, emit, savePrefs, isMine, immoProjets, partOf, projetOfLot, ensureRoleCat } from '../state.js';
import { modal, field, select, confirmBox, toast } from '../ui.js';
import { applyRevision, endLease, revisionDue, LEASE_TYPES, STATUTS, extrasOf } from '../immo-rent.js';
import * as rent from '../immo-rent.js';
import { buildPayload, shareMessage, DOC_KINDS } from '../immo-docs.js';
import { documentsPdf } from '../doc-render.js';
import { phoneDigits, sendUrl } from './immo.js';
import { openFacture } from './facture.js';

// ---------- périmètre ----------
export const inScope = (pid) => !S.immoProjet || pid === S.immoProjet;
export const projetIdOf = (t) => t.projetId || projetOfLot(t.lot);
export const scopeTenants = () => S.data.tenants.filter((t) => inScope(projetIdOf(t)));
export const scopeLots = () => S.lots.filter((l) => inScope(l.projetId));
export const projetNom = (pid) => (immoProjets().find((p) => p.id === pid) || {}).nom || '';
export const shortLot = (l) => String(l || '').replace(/^\d+\.\s*/, '');
export const ctx = () => S;   // S porte data, today, P, lots : c'est le contexte des calculs purs

/** Sélecteur compact du projet (immeuble) affiché en tête des écrans. */
export function scopeBar() {
  const list = immoProjets();
  if (list.length < 2) return null;
  const chip = (id, label) => h('button', { type: 'button', class: 'pchip' + ((S.immoProjet || '') === id ? ' on' : ''), onClick: () => { S.immoProjet = id; savePrefs(); emit(); } }, label);
  return h('div', { class: 'pbar ig-scope' }, chip('', 'Tous les biens'), list.map((p) => chip(p.id, p.nom)));
}

// ---------- statuts ----------
const ST_KIND = { paye: 'good', partiel: 'warn', retard: 'bad', attente: 'info', avenir: 'mute', perdu: 'mute', vacant: 'mute' };
export const statutPill = (st) => h('span', { class: 'pill ' + (ST_KIND[st] || 'mute') }, STATUTS[st] || st);
const LEASE_ST = { active: ['Active', 'good'], terminee: ['Terminée', 'mute'], archivee: ['Archivée', 'mute'], future: ['À venir', 'info'] };
export const leasePill = (t) => { const [l, k] = LEASE_ST[rent.leaseStatus(t, S.today)] || ['—', 'mute']; return h('span', { class: 'pill ' + k }, l); };

// ---------- coordonnées du bailleur (Paramètres) ----------
const param = (k) => (S.data.params.find((p) => p.cle === k) || {}).valeur || '';
export const bailleur = () => ({ nom: param('bailleur_nom') || S.P.nom || '', adresse: param('bailleur_adresse'), tel: param('bailleur_tel'), email: param('bailleur_email') || (S.user && S.user.email) || '', ville: param('bailleur_ville'), signature: param('bailleur_signature') });

// ---------- paiements (encaissements) ----------
const MOYENS = ['Espèces', 'Virement', 'Chèque', 'Versement', 'Autre'];
function payTxs(ten, month, loyer, charges, date, moyen, libelleExtra = '') {
  const base = { activite: 'Immobilier', sens: 'Revenu', devise: 'MAD', date, periode: month, tiers: ten.nom, lot: ten.lot, nature: 'Courant', projetId: projetIdOf(ten), detail: `Moyen : ${moyen}` };
  const refs = new Set(S.data.tx.map((t) => t.ref));
  const ref = (p) => { let r = `${p}${ten.id}:${month}`, n = 2; while (refs.has(r)) r = `${p}${ten.id}:${month}:${n++}`; refs.add(r); return r; };
  const L = ensureRoleCat('Immobilier', 'Revenu', 'loyer', { categorie: 'Loyer', groupe: 'Revenus', icone: '🏠', code: 'immo.rev.loyer' });
  const C = ensureRoleCat('Immobilier', 'Revenu', 'charges_refact', { categorie: 'Charges refacturées', groupe: 'Revenus', icone: '💡', code: 'immo.rev.charges_refacturees' });
  const out = [];
  if (loyer > 0) out.push(...L.pre, upsert('tx', { ...base, categorie: L.cat.categorie, categorieCode: L.cat.code, libelle: `Loyer ${monthLong(month)} — ${ten.nom}${libelleExtra}`, montant: Math.round(loyer * 100) / 100, ref: ref('ECH') }));
  if (charges > 0) out.push(...C.pre, upsert('tx', { ...base, categorie: C.cat.categorie, categorieCode: C.cat.code, libelle: `Charges ${monthLong(month)} — ${ten.nom}${libelleExtra}`, montant: Math.round(charges * 100) / 100, ref: ref('ECC') }));
  return out;
}
const num = (v) => parseFloat(String(v || '').replace(/\s/g, '').replace(',', '.')) || 0;

/** Opérations d'un paiement : d'abord le loyer restant, puis les charges ; un trop-perçu devient une avance sur le mois suivant. */
export function payTxsFor(e, a, date, moyen) {
  const restLoyer = Math.max(0, e.loyerDu - e.loyerPaye), restCharges = Math.max(0, e.chargesDu - e.chargesPaye);
  const toLoyer = Math.min(a, restLoyer);
  // charges fixes : plafonnées au montant du bail (le surplus devient une avance) ; charges variables : tout le surplus va aux charges du mois
  const toCharges = e.chargesFixes ? Math.min(a - toLoyer, restCharges) : a - toLoyer, excess = Math.max(0, a - toLoyer - toCharges);
  const list = payTxs(e.ten, e.month, toLoyer, toCharges, date, moyen);
  if (excess > 0.004) list.push(...payTxs(e.ten, addMonths(e.month, 1), excess, 0, date, moyen, ' (avance)'));
  return list;
}

/** Enregistrer un paiement sur une échéance (partiel ou total ; trop-perçu reporté sur le mois suivant). */
export function openPayment(e) {
  const ten = e.ten;
  if (!isMine(ten)) return toast('Bien partagé en lecture seule.', 'error');
  const amount = h('input', { type: 'text', inputmode: 'decimal', value: String((e.reste || e.du) + (e.chargesFixes ? 0 : Math.max(0, e.chargesDu - e.chargesPaye))).replace('.', ','), class: 'amount num', style: { height: '56px', fontSize: '26px' } });
  const date = h('input', { type: 'date', value: e.month === todayMonth() ? S.today : e.month < todayMonth() ? S.today : S.today });
  const moyen = select(MOYENS.map((x) => ({ value: x, label: x })), 'Espèces');
  const hint = h('div', { class: 'hint num' });
  const upd = () => { const a = num(amount.value); hint.textContent = a > e.reste + 0.5 ? (e.chargesFixes ? `Trop-perçu de ${mad(a - e.reste)} : il sera reporté sur l'échéance suivante.` : `Dont ${mad(a - e.reste)} de charges (eau, électricité…) pour ce mois.`) : a < e.reste - 0.5 ? `Paiement partiel : il restera ${mad(e.reste - a)} (un reçu sera proposé).` : 'Paiement complet : la quittance sera proposée.'; };
  amount.addEventListener('input', upd); upd();
  const go = async () => {
    const a = num(amount.value);
    if (a <= 0) return toast('Saisis un montant.', 'error');
    const list = payTxsFor(e, a, date.value, moyen.value);
    if (!list.length) return toast('Rien à encaisser sur cette échéance.', 'error');
    if (!(await ops(list, `Paiement de ${mad(a)} enregistré`))) return;
    m.close();
    const after = rent.echeance(S, ten, e.month);
    if (await confirmBox(`Envoyer ${after.statut === 'paye' ? 'la quittance' : 'le reçu'} à ${ten.nom} ?`, { ok: after.statut === 'paye' ? 'Envoyer la quittance' : 'Envoyer le reçu', title: 'Document' })) await issueAndShare(after.doc, { e: after, ten });
  };
  const m = modal({ title: 'Enregistrer un paiement', sub: `${ten.nom} · ${shortLot(ten.lot)} · ${monthLong(e.month)}`, width: 480,
    body: [h('div', { class: 'field' }, h('label', null, 'Montant reçu (MAD)'), amount, hint),
      h('div', { class: 'grid2' }, field('Date d’encaissement', date), field('Moyen de paiement', moyen)),
      h('div', { class: 'muted num' }, e.chargesFixes ? `Dû : ${mad(e.du)} (loyer ${mad(e.loyerDu)} + charges ${mad(e.chargesDu)}) · déjà reçu : ${mad(e.paye)}` : `Loyer dû : ${mad(e.loyerDu)} · charges estimées : ${mad(e.chargesDu)} (variables) · déjà reçu : ${mad(e.paye + e.chargesPaye)}`)],
    footer: [h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary lg', onClick: go }, icon('check', 17), 'Enregistrer')] });
  amount.focus(); amount.select();
}

/** Marquer une échéance comme perdue (impayé irrécouvrable) ou annuler ce marquage. */
export async function togglePerdu(e) {
  const ten = e.ten, pertes = { ...((ten.meta && ten.meta.pertes) || {}) };
  if (pertes[e.month]) delete pertes[e.month];
  else { if (!(await confirmBox(`Classer l'échéance de ${monthLong(e.month)} (${mad(e.reste)}) comme perdue ? Elle ne sera plus relancée.`, { ok: 'Classer perdue', danger: true }))) return; pertes[e.month] = true; }
  await ops([upsert('tenant', { ...ten, meta: { ...(ten.meta || {}), pertes } })], pertes[e.month] ? 'Échéance classée perdue' : 'Échéance rétablie');
}

// ---------- documents ----------
/** Crée le document (numéro attribué par le serveur) et le renvoie avec son numéro. */
export async function issueDocument(kind, { e = null, ten, niveau = 1, revision = null, regul = null, date = S.today }) {
  const pid = projetIdOf(ten);
  // même document déjà émis (même type, location, période, montant) : on le réutilise, sans nouveau numéro
  if (['avis', 'recu', 'quittance', 'facture'].includes(kind) && e) {
    const prev = S.data.documents.find((d) => d.kind === kind && d.tenantId === ten.id && d.periode === e.month && Math.abs(Number(d.montant) - Number(e.du)) < 0.01 && (kind !== 'recu' || Math.abs(Number((d.payload || {}).paye) - e.paye) < 0.01));
    if (prev) return prev;
  }
  const payload = buildPayload(kind, { e, ten, bailleur: bailleur(), projet: projetNom(pid), date, niveau, revision, regul });
  const id = crypto.randomUUID();
  const ok = await ops([upsert('document', { id, kind, tenantId: ten.id, tenant: ten.nom, lot: ten.lot, projetId: pid, periode: payload.periode, date, montant: payload.total || 0, payload, envois: [] })]);
  if (!ok) return null;
  const doc = S.data.documents.find((d) => d.id === id) || { id, kind, payload, numero: '' };
  return doc;
}
export const docPayload = (d) => ({ ...(d.payload || {}), numero: d.numero || (d.payload || {}).numero || '' });
const docName = (d) => `${(DOC_KINDS[d.kind] || {}).court || 'document'} ${d.numero || ''} ${d.tenant || ''}`.trim().replace(/[^\w\- àâçéèêëîïôûùüÿñæœ]/gi, '_');

function download(file) { const a = h('a', { href: URL.createObjectURL(file), download: file.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }

/** Partage d'un ou plusieurs documents (PDF) : feuille de partage du téléphone, sinon téléchargement + WhatsApp / SMS / e-mail. */
export async function shareDocuments(docs, ten = null) {
  if (!docs.length) return;
  let file;
  try { file = await documentsPdf(docs.map(docPayload), docs.length === 1 ? docName(docs[0]) : `documents-${docs.length}`); }
  catch (err) { return toast('Impossible de générer le PDF : ' + err.message, 'error'); }
  const text = docs.length === 1 ? shareMessage(docPayload(docs[0])) : `Documents (${docs.length})`;
  const log = async (canal) => { const list = docs.filter(isMine).map((d) => upsert('document', { ...d, envois: [...(d.envois || []), { canal, at: new Date().toISOString() }] })); if (list.length) await ops(list); };
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title: file.name }); await log('Partage'); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  download(file);
  const t = ten || S.data.tenants.find((x) => x.id === docs[0].tenantId);
  const tel = t ? phoneDigits(t.contact) : '';
  const m = modal({ title: 'Document prêt', sub: `${file.name} a été téléchargé`, width: 460,
    body: [h('p', null, 'Envoyez-le à votre locataire (joignez le PDF téléchargé) :'), h('pre', { class: 'ig-msg', dir: 'auto' }, text)],
    footer: [h('span', { class: 'sp' }),
      tel ? h('button', { class: 'btn', onClick: () => { window.open(sendUrl('WhatsApp', tel, text), '_blank'); log('WhatsApp'); m.close(); } }, icon('message', 16), 'WhatsApp') : null,
      t && t.email ? h('a', { class: 'btn', href: `mailto:${encodeURIComponent(t.email)}?subject=${encodeURIComponent(file.name)}&body=${encodeURIComponent(text)}`, onClick: () => { log('E-mail'); m.close(); } }, icon('send', 16), 'E-mail') : null,
      h('button', { class: 'btn primary', onClick: () => m.close() }, 'Fermer')] });
}
export async function issueAndShare(kind, opts) { const d = await issueDocument(kind, opts); if (d) await shareDocuments([d], opts.ten); return d; }

// ---------- formulaire de location (bail) ----------
export function openLeaseForm(t = {}, { lot = '' } = {}) {
  const editing = !!t.id;
  const lots = scopeLots().filter(isMine);
  const lotSel = select([{ value: '', label: '— Choisir le lot —' }, ...lots.map((l) => ({ value: l.nom, label: `${l.nom}${l.projetId ? ' · ' + projetNom(l.projetId) : ''}` }))], t.lot || lot || '');
  const inp = (v, attrs = {}) => h('input', { type: 'text', value: v ?? '', ...attrs });
  const nom = inp(t.nom, { placeholder: 'Prénom Nom' }), contact = inp(t.contact, { type: 'tel', placeholder: '+212 6…' }), email = inp(t.email, { type: 'email' });
  const type = select(LEASE_TYPES.map((x) => ({ value: x, label: x })), t.type || 'Habitation');
  const entree = inp(t.entree || S.today, { type: 'date' }), sortie = inp(t.sortie || '', { type: 'date' });
  const loyer = inp(t.loyer || '', { type: 'number', min: 0, step: 50 }), charges = inp(t.charges ?? 0, { type: 'number', min: 0, step: 5 }), caution = inp(t.caution || '', { type: 'number', min: 0, step: 50 });
  const period = select([{ value: 'Mensuel', label: 'Mensuel' }, { value: 'Trimestriel', label: 'Trimestriel' }], t.periodicite || 'Mensuel');
  const jour = inp(t.jourPaiement || '', { type: 'number', min: 1, max: 28, placeholder: String(Math.round(S.P.notifNum('loyer_jour', 5))) });
  const revTaux = inp((t.revision || {}).taux || '', { type: 'number', min: 0, step: 0.5, placeholder: 'ex. 8' }), revMois = inp((t.revision || {}).mois || '', { type: 'number', min: 0, step: 12, placeholder: 'ex. 36' });
  const garant = inp((t.meta || {}).garant || ''), metier = inp(t.metier), note = h('textarea', null, t.note || '');
  const fixes = h('input', { type: 'checkbox', checked: !!(t.meta || {}).chargesFixes });
  const lignes = (Array.isArray(t.lignes) ? t.lignes : []).map((l) => ({ ...l }));
  const linesBox = h('div', { class: 'ig-lines' });
  const drawLines = () => {
    linesBox.replaceChildren(...lignes.map((l, i) => h('div', { class: 'ig-line' },
      h('input', { type: 'text', value: l.libelle || '', placeholder: 'Libellé (ex. Ménage, Eau, Parking)', onInput: (ev) => { l.libelle = ev.target.value; } }),
      h('input', { type: 'number', value: l.montant || '', min: 0, step: 5, placeholder: 'MAD', onInput: (ev) => { l.montant = +ev.target.value || 0; } }),
      h('button', { type: 'button', class: 'btn ghost sm', onClick: () => { lignes.splice(i, 1); drawLines(); } }, icon('x', 14)))),
    h('button', { type: 'button', class: 'btn sm', onClick: () => { lignes.push({ libelle: '', montant: 0 }); drawLines(); } }, icon('plus', 14), 'Ajouter un montant'));
  };
  drawLines();
  lotSel.addEventListener('change', () => { const l = S.lots.find((x) => x.nom === lotSel.value); if (l && !loyer.value) loyer.value = l.loyer || ''; });
  const err = h('div', { class: 'err' });
  const save = async () => {
    if (!lotSel.value || !nom.value.trim()) { err.textContent = 'Le lot et le nom du locataire sont obligatoires.'; return; }
    const item = { ...t, id: t.id || 0, version: t.version, projetId: projetOfLot(lotSel.value), lot: lotSel.value, nom: nom.value.trim(), contact: contact.value.trim(), email: email.value.trim(), type: type.value,
      entree: entree.value, sortie: sortie.value, loyer: +loyer.value || 0, charges: +charges.value || 0, caution: +caution.value || 0, periodicite: period.value, jourPaiement: +jour.value || null,
      lignes: lignes.filter((l) => l.libelle && l.montant > 0), revision: { taux: +revTaux.value || 0, mois: +revMois.value || 0 }, metier: metier.value.trim(), note: note.value.trim(),
      statut: sortie.value && sortie.value < S.today ? 'terminee' : t.statut === 'archivee' ? 'archivee' : 'active', meta: { ...(t.meta || {}), garant: garant.value.trim(), chargesFixes: fixes.checked } };
    if (await ops([upsert('tenant', item)], editing ? 'Location modifiée' : 'Location créée')) m.close();
  };
  const m = modal({ title: editing ? 'Modifier la location' : 'Nouvelle location', sub: 'Bail : lot, locataire, montants, échéancier', width: 720,
    body: [
      h('div', { class: 'grid2' }, field('Lot', lotSel), field('Type de location', type)),
      h('h4', { class: 'ig-h4' }, 'Locataire'),
      h('div', { class: 'grid3' }, field('Nom', nom), field('Téléphone (WhatsApp)', contact), field('E-mail', email)),
      h('div', { class: 'grid2' }, field('Garant', garant), field('Profession', metier)),
      h('h4', { class: 'ig-h4' }, 'Bail et montants'),
      h('div', { class: 'grid2' }, field('Début', entree), field('Fin', sortie, 'Vide si le bail est en cours')),
      h('div', { class: 'grid3' }, field('Loyer (MAD)', loyer), field('Charges forfaitaires (MAD)', charges), field('Dépôt de garantie (MAD)', caution)),
      field('Autres montants mensuels', linesBox, 'Ajoutés à chaque échéance (eau, électricité forfaitaire, ménage, parking…)'),
      h('label', { class: 'split', style: { fontSize: '14px' } }, fixes, 'Charges fixes comprises dans l’échéance (sinon : charges variables, réglées selon facture, sans bloquer le statut du loyer)'),
      h('h4', { class: 'ig-h4' }, 'Échéancier et révision'),
      h('div', { class: 'grid2' }, field('Périodicité', period), field('Jour limite de paiement', jour, 'Au-delà, l’échéance passe « en retard »')),
      h('div', { class: 'grid2' }, field('Révision du loyer (%)', revTaux), field('Tous les … mois', revMois, 'Vigie vous alertera à chaque échéance de révision')),
      field('Note', note), err],
    footer: [h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary lg', onClick: save }, 'Enregistrer')] });
}

/** Terminer une location : date de départ, retenue sur dépôt, remboursement du dépôt, quittance finale. */
export function openEndLease(t) {
  if (!isMine(t)) return toast('Bien partagé en lecture seule.', 'error');
  const d = h('input', { type: 'date', value: S.today });
  const retenue = h('input', { type: 'number', min: 0, step: 50, value: 0 });
  const refund = h('input', { type: 'checkbox', checked: (Number(t.caution) || 0) > 0 });
  const go = async () => {
    const r = endLease(t, { date: d.value, retenue: +retenue.value || 0 });
    const list = [upsert('tenant', r.ten)];
    if (refund.checked && r.caution > 0) {
      const C = ensureRoleCat('Immobilier', 'Dépense', 'caution_out', { categorie: 'Remboursement de caution', groupe: 'Cautions', nature: 'Financement', icone: '↩️', code: 'immo.dep.caution_rendue' });
      list.push(...C.pre, upsert('tx', { activite: 'Immobilier', sens: 'Dépense', devise: 'MAD', date: d.value, categorie: C.cat.categorie, categorieCode: C.cat.code, libelle: `Remboursement du dépôt de garantie — ${t.nom}`, montant: r.caution, tiers: t.nom, lot: t.lot, projetId: projetIdOf(t), nature: 'Financement', ref: `CAU${t.id}` }));
    }
    if (await ops(list, 'Location terminée')) m.close();
  };
  const m = modal({ title: `Terminer la location de ${t.nom}`, sub: shortLot(t.lot), width: 480,
    body: [field('Date de départ', d, 'Le dernier loyer est calculé au prorata des jours occupés.'), field('Retenue sur le dépôt de garantie (MAD)', retenue, `Dépôt versé : ${mad(t.caution || 0)}`),
      h('label', { class: 'split', style: { fontSize: '14px' } }, refund, 'Enregistrer le remboursement du dépôt (opération de dépense)')],
    footer: [h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary', onClick: go }, 'Terminer la location')] });
}

/** Révision du loyer : taux, date d'effet, nouveau loyer, lettre bilingue. */
export function openRevision(t) {
  if (!isMine(t)) return toast('Bien partagé en lecture seule.', 'error');
  const rd = revisionDue(t, S.today);
  const taux = h('input', { type: 'number', step: 0.5, min: 0, value: (t.revision || {}).taux || rd?.taux || 0 });
  const date = h('input', { type: 'date', value: rd?.date && rd.date >= S.today ? rd.date : `${addMonths(todayMonth(), 1)}-01` });
  const nouveau = h('input', { type: 'number', step: 10, min: 0 });
  const info = h('div', { class: 'muted num' });
  const calc = () => { const r = applyRevision(t, { taux: +taux.value || 0, date: date.value }); nouveau.value = r.apres; info.textContent = `Loyer actuel ${mad(r.avant)} → ${mad(r.apres)} à partir du ${fmtDate(date.value)}`; };
  taux.addEventListener('input', calc); date.addEventListener('input', calc); calc();
  const go = async () => {
    const r = applyRevision(t, { taux: +taux.value || 0, date: date.value, nouveau: +nouveau.value || null });
    if (!(await ops([upsert('tenant', r.ten)], `Loyer révisé : ${mad(r.apres)}`))) return;
    m.close();
    const fresh = S.data.tenants.find((x) => x.id === t.id) || r.ten;
    if (await confirmBox('Envoyer la lettre de révision au locataire ?', { ok: 'Envoyer la lettre' })) await issueAndShare('revision', { ten: fresh, revision: { date: date.value, avant: r.avant, apres: r.apres, taux: +taux.value || 0 } });
  };
  const m = modal({ title: `Réviser le loyer — ${t.nom}`, sub: shortLot(t.lot), width: 480,
    body: [h('div', { class: 'grid2' }, field('Taux de révision (%)', taux), field('Date d’effet', date)), field('Nouveau loyer (MAD, arrondi modifiable)', nouveau), info,
      h('div', { class: 'note' }, 'Les échéances antérieures à la date d’effet gardent l’ancien loyer ; l’historique est conservé.')],
    footer: [h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary', onClick: go }, 'Appliquer la révision')] });
}

/** Boutons d'action d'une échéance (encaisser, document, relancer, perdu). */
export function echeanceActions(e, { compact = false } = {}) {
  const mine = isMine(e.ten);
  const docLabel = { avis: 'Avis d’échéance', recu: 'Reçu', quittance: 'Quittance' }[e.doc];
  return h('div', { class: 'row-actions ig-actions' },
    mine && e.reste > 0 && e.statut !== 'perdu' ? h('button', { class: 'btn primary sm', onClick: () => openPayment(e) }, icon('check', 14), 'Encaisser') : null,
    h('button', { class: 'btn sm', onClick: () => issueAndShare(e.doc, { e, ten: e.ten }) }, icon('file', 14), compact ? '' : docLabel),
    !compact && mine ? h('button', { class: 'btn sm', 'data-facture-btn': e.ten.id, title: 'Facture du mois avec relevés eau / électricité (image WhatsApp)', onClick: () => openFacture(e.ten, { phone: phoneDigits(e.ten.contact) }) }, icon('file', 14), 'Facture eau/élec') : null,
    !compact && mine && ['retard', 'partiel'].includes(e.statut) ? h('button', { class: 'btn sm', onClick: () => issueAndShare('relance', { e, ten: e.ten, niveau: rent.relanceLevel(e.joursRetard) }) }, icon('message', 14), 'Relancer') : null,
    !compact && mine && (e.reste > 0 || e.statut === 'perdu') && e.month < todayMonth() ? h('button', { class: 'btn ghost sm', onClick: () => togglePerdu(e) }, e.statut === 'perdu' ? 'Rétablir' : 'Perdu') : null);
}

export { mad, eur, sum, extrasOf, partOf, rent };
