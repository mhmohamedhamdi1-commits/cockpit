// Finance Immo — Outils : révision des loyers, régularisation des charges, électricité de l'immeuble.
import { h, icon, mad, fmtDate, monthLong, addMonths } from '../util.js';
import { S, isMine, ops, upsert, emit, todayMonth, immoProjets, ensureRoleCat } from '../state.js';
import { segmented, empty, field, select, toast, confirmBox } from '../ui.js';
import { rent, scopeBar, scopeTenants, shortLot, openRevision, issueDocument, shareDocuments, projetIdOf, inScope } from './immo-ui.js';

const V = { tab: 'revision', from: null, to: null, codes: null, projet: '' };
export function meta() { return { title: 'Outils', sub: 'Révision des loyers, régularisation des charges', period: false, immoToggle: false, activity: false }; }
export function badge() { return 0; }

function tabRevision() {
  const tens = scopeTenants().filter((t) => rent.leaseStatus(t, S.today) === 'active');
  const rows = tens.map((t) => { const rv = rent.revisionDue(t, S.today); const revs = (t.meta && t.meta.revisions) || [];
    return h('tr', null, h('td', null, h('b', null, t.nom), h('span', { class: 'sub' }, shortLot(t.lot))), h('td', { class: 'r num' }, mad(t.loyer)),
      h('td', null, rv ? [fmtDate(rv.date), h('span', { class: 'sub' }, `+${rv.taux} % tous les ${(t.revision || {}).mois} mois`)] : h('span', { class: 'muted' }, 'non prévue')),
      h('td', null, rv && rv.due ? h('span', { class: 'pill bad' }, 'due') : rv && rv.bientot ? h('span', { class: 'pill warn' }, 'bientôt') : null, revs.length ? h('span', { class: 'sub' }, `${revs.length} révision(s) passée(s)`) : null),
      h('td', { class: 'r' }, isMine(t) ? h('button', { class: 'btn sm', onClick: () => openRevision(t) }, icon('percent', 14), 'Réviser') : null)); });
  return [h('section', { class: 'card' }, h('header', null, h('h2', null, 'Révision des loyers'), h('div', { class: 'sub' }, 'Taux et fréquence définis dans chaque location (au Maroc, la révision est encadrée par la loi : vérifiez le plafond applicable à votre bail)')),
    rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl ig-tbl' }, h('thead', null, h('tr', null, ...['Location', 'Loyer actuel', 'Prochaine révision', '', ''].map((x) => h('th', null, x)))), h('tbody', null, rows))) : empty('Aucune location active', ''))];
}

function tabRegularisation() {
  const year = S.today.slice(0, 4);
  V.from ??= `${+year - 1}-01`; V.to ??= `${+year - 1}-12`;
  const projets = immoProjets().filter((p) => isMine(p) && inScope(p.id));
  if (!V.projet || !projets.some((p) => p.id === V.projet)) V.projet = projets[0]?.id || '';
  const depCats = [...new Map(S.data.tx.filter((t) => t.activite === 'Immobilier' && t.sens === 'Dépense' && (!V.projet || t.projetId === V.projet)).map((t) => [t.categorieCode || t.categorie, t.categorie])).entries()];
  V.codes ??= depCats.filter(([, n]) => /eau|élec|elec|ménage|menage|nettoyage|syndic|ascenseur|minuterie|commun/i.test(n)).map(([c]) => c);
  const tens = S.data.tenants.filter((t) => projetIdOf(t) === V.projet && t.statut !== 'archivee');
  const r = rent.regularisation(S, { tenants: tens, from: V.from, to: V.to, codes: V.codes, projetId: V.projet });
  const from = h('input', { type: 'month', value: V.from, onChange: (e) => { V.from = e.target.value; emit(); } }), to = h('input', { type: 'month', value: V.to, onChange: (e) => { V.to = e.target.value; emit(); } });
  const pSel = select(projets.map((p) => ({ value: p.id, label: p.nom })), V.projet); pSel.addEventListener('change', () => { V.projet = pSel.value; V.codes = null; emit(); });
  const cats = h('div', { class: 'ig-cats' }, depCats.map(([c, n]) => h('label', { class: 'ig-chk' }, h('input', { type: 'checkbox', checked: V.codes.includes(c), onChange: (e) => { V.codes = e.target.checked ? [...V.codes, c] : V.codes.filter((x) => x !== c); emit(); } }), ' ', n)));
  const validate = async () => {
    if (!(await confirmBox(`Enregistrer la régularisation (${r.lignes.length} location(s)) ? Une opération de complément ou de remboursement est créée par locataire, avec un document.`, { ok: 'Enregistrer' }))) return;
    const C = ensureRoleCat('Immobilier', 'Revenu', 'charges_refact', { categorie: 'Charges refacturées', groupe: 'Revenus', icone: '💡', code: 'immo.rev.charges_refacturees' });
    const list = [];
    for (const l of r.lignes.filter((x) => Math.abs(x.solde) >= 1)) {
      const base = { activite: 'Immobilier', devise: 'MAD', date: S.today, periode: todayMonth(), tiers: l.ten.nom, lot: l.ten.lot, projetId: V.projet, nature: 'Courant', ref: `REG${l.ten.id}:${V.from}:${V.to}` };
      if (l.solde > 0) list.push(...C.pre, upsert('tx', { ...base, sens: 'Revenu', categorie: C.cat.categorie, categorieCode: C.cat.code, libelle: `Régularisation des charges ${V.from} → ${V.to} — ${l.ten.nom}`, montant: l.solde }));
      else list.push(upsert('tx', { ...base, sens: 'Dépense', categorie: 'Remboursement de charges', libelle: `Trop-perçu de charges ${V.from} → ${V.to} — ${l.ten.nom}`, montant: -l.solde }));
    }
    if (list.length && !(await ops(list, 'Régularisation enregistrée'))) return;
    const docs = [];
    for (const l of r.lignes) { const d = await issueDocument('regularisation', { ten: l.ten, regul: { from: V.from, to: V.to, quotePart: l.quotePart, provisions: l.provisions, solde: l.solde, periode: V.to } }); if (d) docs.push(d); }
    if (docs.length) await shareDocuments(docs);
  };
  return [h('section', { class: 'card' }, h('header', null, h('h2', null, 'Régularisation des charges'), h('div', { class: 'sub' }, 'Charges récupérables réellement payées comparées aux provisions encaissées, au prorata des mois d’occupation')),
    h('div', { class: 'grid3' }, field('Bien', pSel), field('Du mois', from), field('Au mois', to)),
    field('Dépenses récupérables (catégories)', depCats.length ? cats : h('span', { class: 'muted' }, 'Aucune dépense sur ce bien.')),
    h('div', { class: 'ig-sum num' }, `Dépenses récupérables : ${mad(r.total)} (${r.depenses.length} opération(s))`),
    r.lignes.length ? h('table', { class: 'tbl ig-tbl' }, h('thead', null, h('tr', null, ...['Locataire', 'Mois occupés', 'Quote-part', 'Provisions', 'Solde'].map((x, i) => h('th', { class: i ? 'r' : '' }, x)))),
      h('tbody', null, r.lignes.map((l) => h('tr', null, h('td', null, l.ten.nom, h('span', { class: 'sub' }, shortLot(l.ten.lot))), h('td', { class: 'r' }, l.mois), h('td', { class: 'r num' }, mad(l.quotePart)), h('td', { class: 'r num' }, mad(l.provisions)),
        h('td', { class: 'r num ' + (l.solde > 0 ? 'neg' : 'pos') }, `${l.solde > 0 ? 'à payer ' : 'à rembourser '}${mad(Math.abs(l.solde))}`))))) : empty('Aucune location sur la période', ''),
    r.lignes.length && r.total > 0 ? h('div', { class: 'row-actions', style: { marginTop: '12px' } }, h('button', { class: 'btn primary', onClick: validate }, icon('check', 15), 'Enregistrer et envoyer les décomptes')) : null)];
}

function tabElec() {
  return [h('section', { class: 'card' }, h('header', null, h('h2', null, 'Électricité de l’immeuble')), h('p', null, 'Le rappel de paiement de la facture d’électricité (du ', String(Math.round(S.P.notifNum('elec_debut', 1))), ' au ', String(Math.round(S.P.notifNum('elec_fin', 3))), ' de chaque mois) se règle dans Paramètres › Notifications.'),
    h('a', { class: 'btn', href: '#/settings' }, 'Ouvrir les paramètres'))];
}

export function render() {
  const tabs = segmented([{ value: 'revision', label: 'Révision des loyers' }, { value: 'regularisation', label: 'Régularisation des charges' }, { value: 'elec', label: 'Électricité' }], V.tab, (v) => { V.tab = v; emit(); }, 'ig-tabs');
  return [scopeBar(), tabs, ...({ revision: tabRevision, regularisation: tabRegularisation, elec: tabElec }[V.tab]())];
}
export { toast, monthLong, addMonths };
