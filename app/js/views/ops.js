import { h, icon, eur, fmtDate, norm, clear, sum, num0 } from '../util.js';
import { S } from '../state.js';
import { txs, eurOf, byDateDesc, summable } from '../calc.js';
import { empty, select } from '../ui.js';
import { openTxForm } from '../txform.js';
import { swipeTxRow } from '../swipe.js';
import { actDot, catChip, amountEl, natureBadge, txAvatar } from './common.js';

export function meta() { return { title: 'Opérations', sub: 'Toutes les entrées et sorties', activity: 'ops', immoToggle: false }; }

const F = { q: '', sens: '', cat: '', nature: '', limit: 120 };

export function render() {
  const base = txs({ entreprise: true });   // la liste montre aussi l'entreprise ; les totaux du pied de tableau ne la cumulent pas avec le perso
  const cats = [...new Set(base.map((t) => t.categorie))].sort((a, b) => a.localeCompare(b));
  const out = h('div');
  const body = h('div');
  const draw = () => {
    const q = norm(F.q.trim());
    let list = base.filter((t) => (!F.sens || t.sens === F.sens) && (!F.cat || t.categorie === F.cat) && (!F.nature || t.nature === F.nature) &&
      (!q || norm([t.libelle, t.categorie, t.tiers, t.lot, t.note, t.detail].join(' ')).includes(q)));
    list = list.sort(byDateDesc);
    const sm = list.filter((t) => summable(t));
    const rev = sum(sm.filter((t) => t.sens === 'Revenu' && t.nature === 'Courant'), eurOf), dep = sum(sm.filter((t) => t.sens === 'Dépense' && t.nature === 'Courant'), eurOf);
    clear(body);
    if (!list.length) { body.append(empty('Aucune opération', 'Aucun résultat avec ces filtres sur la période choisie.')); return; }
    const shown = list.slice(0, F.limit);
    body.append(h('table', { class: 'tbl txlist' },
      h('thead', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'Libellé'), h('th', null, 'Catégorie'), h('th', null, 'Activité'), h('th', null), h('th', { class: 'r' }, 'Montant'))),
      h('tbody', null, shown.map((t) => swipeTxRow(h('tr', { class: 'click' + (t._pending ? ' pending' : ''), onClick: () => openTxForm(t) },
        h('td', { class: 'c-date', style: { whiteSpace: 'nowrap', color: 'var(--ink-2)' } }, fmtDate(t.date)),
        h('td', { class: 'c-lib' }, h('span', { class: 'lib' }, txAvatar(t), h('span', { class: 'txt' }, t.libelle, h('small', null, [h('span', { class: 'm-only' }, [fmtDate(t.date), t.categorie].join(' · ') + ([t.tiers, t.lot, t.detail].some(Boolean) ? ' · ' : '')), [t.tiers, t.lot, t.detail].filter(Boolean).join(' · ')])))),
        h('td', { class: 'c-cat' }, catChip(t)), h('td', { class: 'c-act', style: { whiteSpace: 'nowrap' } }, actDot(t.activite), t.activite), h('td', { class: 'c-nat' }, natureBadge(t)), h('td', { class: 'r c-amt' }, amountEl(t))), t))),
      h('tfoot', null, h('tr', null, h('td', { colspan: 4 }, `${list.length} opération${list.length > 1 ? 's' : ''}`), h('td', { class: 'r', colspan: 2 }, `${S.activity === 'Tout' && sm.length < list.length ? 'Hors Entreprise : ' : ''}Revenus ${eur(rev)} · Dépenses ${eur(dep)} · Résultat `, h('span', { class: rev - dep >= 0 ? 'pos' : 'neg' }, (rev - dep >= 0 ? '+' : '') + eur(rev - dep)))))));
    if (list.length > shown.length) body.append(h('div', { style: { textAlign: 'center', padding: '14px' } }, h('button', { class: 'btn', onClick: () => { F.limit += 200; draw(); } }, `Afficher plus (${list.length - shown.length} restantes)`)));
  };
  const search = h('input', { type: 'search', placeholder: 'Rechercher un libellé, une catégorie, un locataire…', value: F.q });
  search.addEventListener('input', () => { F.q = search.value; F.limit = 120; draw(); });
  const sensSel = select([{ value: '', label: 'Revenus et dépenses' }, { value: 'Revenu', label: 'Revenus' }, { value: 'Dépense', label: 'Dépenses' }], F.sens);
  sensSel.addEventListener('change', () => { F.sens = sensSel.value; F.limit = 120; draw(); });
  const catSel = select([{ value: '', label: 'Toutes catégories' }, ...cats.map((c) => ({ value: c, label: c }))], F.cat);
  catSel.addEventListener('change', () => { F.cat = catSel.value; F.limit = 120; draw(); });
  const natSel = select([{ value: '', label: 'Toutes natures' }, { value: 'Courant', label: 'Courant' }, { value: 'Investissement', label: 'Investissement' }, { value: 'Financement', label: 'Financement' }], F.nature);
  natSel.addEventListener('change', () => { F.nature = natSel.value; F.limit = 120; draw(); });
  draw();
  out.append(h('div', { class: 'card' }, h('header', null, h('h2', null, 'Liste des opérations'), h('span', { class: 'sub' }, `${base.length} sur la période`)),
    h('div', { class: 'filters', style: { marginBottom: '12px' } }, h('div', { class: 'grow' }, icon('search', 17), search), sensSel, catSel, natSel), body));
  return out;
}

// Raccourci de l'icône (« Nouvelle opération ») : #/ops?new=1
export function onArgs(a) { if (a.new) { openTxForm(); history.replaceState(null, '', '#/ops'); } }
