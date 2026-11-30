// Écran « Reporting » : tableau mois par mois façon Excel (même mise en forme que la feuille Reporting).
// Finance : reporting perso (Revenu, Dépenses, Résultat, Projets & Investissement, Impôts, CashFlow, Patrimoine, % Épargne).
// Finance Immo : reporting immobilier (MAD, ma part / 100 %, par projet). Cockpit : les deux, au choix.
import { h, icon, clear } from '../util.js';
import { S, emit, savePrefs, partOf, immoProjets } from '../state.js';
import { groupOf } from '../calc.js';
import { activeTenants } from '../core.js';
import { segmented } from '../ui.js';
import { comptesAt, valueAt, netWorthParts, ensureQuotes } from '../market.js';
import { reportPerso, reportImmo } from '../report.js';
import { isImmo as isImmoEd, isFull } from '../edition.js';
import { openDetail } from './detail.js';

const st = { year: null, kind: null, open: new Set() };
const kind = () => (isImmoEd ? 'immo' : isFull ? (st.kind || 'perso') : 'perso');
export function meta() { return { title: 'Reporting', sub: kind() === 'immo' ? 'Immobilier mois par mois, en dirhams' : 'Revenus, dépenses, résultat, cashflow et patrimoine mois par mois', period: false, immoToggle: kind() === 'immo' }; }
export function badge() { return 0; }

const NF = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
// format Excel : entiers, « - » pour zéro, signe moins typographique
const fmt = (v, pct) => {
  if (v == null || Number.isNaN(v)) return '';
  if (pct) return `${Math.round(v * 100)}%`;
  const r = Math.round(v);
  if (!r) return '-';
  return NF.format(r).replace(/ /g, ' ').replace('-', '−');
};

function build() {
  const year = st.year || Number(S.today.slice(0, 4));
  if (kind() === 'immo') {
    const pid = S.immoProjet && immoProjets().some((p) => p.id === S.immoProjet) ? S.immoProjet : '';
    const inScope = (id) => !pid || id === pid;
    const lots = S.lots.filter((l) => inScope(l.projetId));
    const names = new Set(lots.map((l) => l.nom));
    return reportImmo({
      tx: S.data.tx.filter((t) => t.activite === 'Immobilier' && inScope(t.projetId)), today: S.today, year,
      toMad: (t) => (t.devise === 'MAD' ? Number(t.montant) : Number(t.montantEur) / (S.P.taux || 0.092)),
      part: S.immoView === 'mine' ? (t) => partOf(t.projetId) : null,
      occupancyAt: (date) => (lots.length ? activeTenants(S, date).filter((t) => names.has(t.lot)).length / lots.length : null),
    });
  }
  ensureQuotes();
  const immo = netWorthParts().immo;
  return reportPerso({ tx: S.data.tx, groupOf, today: S.today, year, ajustement: S.P.cfAjust || 0, ajustementDate: S.P.cfAjustDate || '',
    patrimoineAt: (date) => comptesAt(date) + (S.data.ordres && S.data.ordres.length ? valueAt(date) : 0) + immo });
}

function table(rep) {
  const { cols, rows } = rep;
  const hidden = (r) => r.parent && !st.open.has(r.parent);
  const thead = h('thead', null, h('tr', null, h('th', { class: 'rp-lab' }, ''), cols.map((c) => h('th', { class: `rp-${c.kind}${c.current && c.kind === 'month' ? ' rp-cur' : ''}${c.future ? ' rp-fut' : ''}` }, c.label))));
  const body = rows.filter((r) => !hidden(r)).map((r) => {
    let prev = null;
    const cells = cols.map((c) => {
      let v = r.values[c.key];
      let carried = false;
      if (r.stock && v == null && c.future && c.kind === 'month' && prev != null) { v = prev; carried = true; }   // comme la feuille : le dernier solde est reporté
      if (c.kind === 'month') prev = v;
      const neg = typeof v === 'number' && Math.round(v) < 0;
      // une cellule de ligne « détaillable » ouvre sa fiche (catégories et opérations de ce mois / de cette année)
      const target = r.open || r.kind, click = target && rep.devise !== 'MAD' && (r.stock ? !c.future : !c.future);
      const go = click ? () => openDetail(target, { from: c.from, to: c.to, cats: r.kind ? r.cats : undefined, title: r.label }) : null;
      return h('td', { class: `num rp-${c.kind}${c.current && c.kind === 'month' ? ' rp-curc' : ''}${neg ? ' rp-neg' : ''}${carried || (c.future && !r.stock) ? ' rp-futc' : ''}${go ? ' rp-click' : ''}`, ...(go ? { role: 'button', tabindex: 0, onClick: go, onKeydown: (e) => { if (e.key === 'Enter') go(); }, 'aria-label': `${r.label}, ${c.label} : voir le détail` } : {}) }, fmt(v, r.pct));
    });
    const open = st.open.has(r.id);
    const lab = h('th', { class: 'rp-lab', scope: 'row' },
      r.expandable ? h('button', { type: 'button', class: 'rp-tog', 'aria-expanded': String(open), onClick: () => { if (open) st.open.delete(r.id); else st.open.add(r.id); emit(); } }, icon(open ? 'chevdown' : 'right', 12), r.label) : r.label);
    return h('tr', { class: `rp-row ${r.cls}` }, lab, cells);
  });
  return h('div', { class: 'rp-wrap' }, h('table', { class: 'rp' }, thead, h('tbody', null, body)));
}

export function render() {
  const year = st.year || Number(S.today.slice(0, 4));
  const rep = build();
  const nav = h('div', { class: 'rp-bar' },
    h('div', { class: 'rp-yearnav' },
      h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Année précédente', onClick: () => { st.year = year - 1; emit(); } }, icon('left', 18)),
      h('b', null, String(year)),
      h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Année suivante', onClick: () => { st.year = year + 1; emit(); } }, icon('right', 18))),
    isFull ? segmented([{ value: 'perso', label: 'Perso' }, { value: 'immo', label: 'Immobilier' }], kind(), (v) => { st.kind = v; emit(); }, 'sm') : null,
    kind() === 'immo' && immoProjets().length > 1 ? segmented([{ value: '', label: 'Tous les projets' }, ...immoProjets().map((p) => ({ value: p.id, label: p.nom }))], S.immoProjet || '', (v) => { S.immoProjet = v; savePrefs(); emit(); }, 'sm') : null,
    h('span', { class: 'rp-unit' }, rep.devise === 'MAD' ? `en dirhams${S.immoView === 'mine' ? ', ma part' : ', 100 %'}` : 'en euros'),
    h('button', { type: 'button', class: 'btn sm ghost', onClick: () => { const all = rep.rows.filter((r) => r.expandable).map((r) => r.id); if (all.every((id) => st.open.has(id))) st.open.clear(); else all.forEach((id) => st.open.add(id)); emit(); } }, icon('list', 14), 'Tout déplier / replier'));
  const card = h('div', { class: 'card rp-card' }, nav, table(rep),
    h('div', { class: 'note', style: { marginTop: '10px' } }, rep.devise === 'MAD'
      ? 'Revenu locatif et dépenses d’exploitation (nature « Courant »), investissement net, financement net (apports, prêts, distributions, cautions). Trésorerie et taux d’occupation : situation en fin de mois.'
      : 'Mêmes règles que ta feuille Reporting : Résultat = Revenu − Dépense totale ; CashFlow = cumul de (Revenu − Dépenses − Projets & Investissement − Impôts), ajustement de rapprochement inclus ; Patrimoine en fin de mois (comptes + bourse + ta part immobilière). Clique sur une ligne ▸ pour voir le détail.'));
  // place le mois en cours en vue sur petit écran
  setTimeout(() => { const w = document.querySelector('.rp-wrap'), c = w && w.querySelector('th.rp-cur'); if (w && c && w.scrollLeft === 0) w.scrollLeft = Math.max(0, c.offsetLeft - w.clientWidth / 2); }, 0);
  return [card];
}
