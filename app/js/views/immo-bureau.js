// Finance Immo — Bureau : raccourcis, situation du mois, alertes, échéances à traiter, rentabilité.
import { h, icon, mad, eur, monthLong, addMonths, fmtDate, sum } from '../util.js';
import { S, todayMonth, isMine } from '../state.js';
import { kpi } from './common.js';
import { openTxForm } from '../txform.js';
import { openProjet } from './immo.js';
import * as home from './immo-home.js';
import { rent, scopeBar, scopeTenants, scopeLots, shortLot, statutPill, echeanceActions, openLeaseForm, openRevision } from './immo-ui.js';

export const advLabel = () => '';
export function badge() { return 0; }
export function meta() { return { title: 'Bureau', sub: 'Vos locations en un coup d’œil', immoToggle: true, activity: false }; }

function model() {
  const cur = todayMonth(), tens = scopeTenants();
  const mois = rent.echeancesDuMois(S, tens, cur);
  const impayes = tens.filter((t) => t.statut !== 'archivee').flatMap((t) => rent.impayes(S, t, 12));
  const occ = rent.occupationDuMois(S, scopeLots(), cur);
  const revisions = tens.filter((t) => rent.leaseStatus(t, S.today) === 'active').map((t) => ({ t, r: rent.revisionDue(t, S.today) })).filter((x) => x.r && (x.r.due || x.r.bientot));
  const finBail = tens.filter((t) => t.sortie && t.sortie >= S.today && t.sortie <= addMonths(cur, 2) + '-31' && t.statut !== 'archivee');
  const vacants = scopeLots().filter((l) => !S.data.tenants.some((t) => t.lot === l.nom && rent.isActive(t, S.today)));
  return { cur, tens, mois, impayes, occ, revisions, finBail, vacants };
}

export function render() {
  const m = model();
  const attendu = sum(m.mois, (e) => e.du), encaisse = sum(m.mois, (e) => e.paye), retard = sum(m.impayes, (e) => e.reste);
  const shortcuts = h('div', { class: 'card ig-shortcuts' },
    h('button', { class: 'btn', onClick: () => openProjet() }, icon('building', 16), 'Bien'),
    h('button', { class: 'btn', onClick: () => openLeaseForm() }, icon('key', 16), 'Location'),
    h('a', { class: 'btn', href: '#/finances' }, icon('check', 16), 'Encaisser'),
    h('a', { class: 'btn', href: '#/finances?tab=echeances' }, icon('file', 16), 'Quittances'),
    h('button', { class: 'btn', onClick: () => openTxForm({ activite: 'Immobilier', sens: 'Revenu', devise: 'MAD' }) }, icon('plus', 16), 'Revenu'),
    h('button', { class: 'btn', onClick: () => openTxForm({ activite: 'Immobilier', sens: 'Dépense', devise: 'MAD' }) }, icon('dash', 16), 'Dépense'));
  const kpis = h('div', { class: 'kpis' },
    kpi({ title: `Attendu en ${monthLong(m.cur).split(' ')[0]}`, value: mad(attendu), sub: `${m.mois.length} échéance(s) · ≈ ${eur(attendu * S.P.taux)}`, ic: 'calendar' }),
    kpi({ title: 'Encaissé ce mois', value: mad(encaisse), sub: attendu ? `${Math.round((encaisse / attendu) * 100)} % de l’attendu` : '—', ic: 'check' }),
    kpi({ title: 'Impayés (12 mois)', value: h('span', { class: retard > 0 ? 'neg' : '' }, mad(retard)), sub: `${m.impayes.length} échéance(s) en retard ou partielles`, ic: 'alert' }),
    kpi({ title: 'Occupation', value: m.occ.taux == null ? '—' : `${Math.round(m.occ.taux * 100)} %`, sub: `${m.occ.occupes} / ${m.occ.total} lots loués`, ic: 'building' }));
  const alerts = [];
  if (m.impayes.length) alerts.push(h('a', { class: 'ig-alert bad', href: '#/finances?tab=relances' }, icon('alert', 16), `${m.impayes.length} loyer(s) en retard — ${mad(retard)} à recouvrer`, h('span', { class: 'sp' }), 'Relancer'));
  for (const x of m.revisions) alerts.push(h('button', { class: 'ig-alert warn', onClick: () => openRevision(x.t) }, icon('percent', 16), `Révision ${x.r.due ? 'due' : 'prévue'} le ${fmtDate(x.r.date)} — ${x.t.nom} (${shortLot(x.t.lot)}, +${x.r.taux} %)`, h('span', { class: 'sp' }), 'Réviser'));
  for (const t of m.finBail) alerts.push(h('a', { class: 'ig-alert info', href: '#/locations' }, icon('calendar', 16), `Fin de bail le ${fmtDate(t.sortie)} — ${t.nom} (${shortLot(t.lot)})`));
  if (m.vacants.length) alerts.push(h('a', { class: 'ig-alert info', href: '#/biens' }, icon('key', 16), `${m.vacants.length} lot(s) vacant(s) : ${m.vacants.slice(0, 4).map((l) => shortLot(l.nom)).join(', ')}`, h('span', { class: 'sp' }), 'Louer'));
  const todo = m.mois.filter((e) => e.reste > 0 && e.statut !== 'perdu').sort((a, b) => (a.statut === 'retard' ? -1 : 1) - (b.statut === 'retard' ? -1 : 1));
  home.EMB.on = true;
  const rentab = home.render();
  home.EMB.on = false;
  return [scopeBar(), shortcuts, kpis,
    h('section', { class: 'card' }, h('header', null, h('h2', null, 'À faire'), h('div', { class: 'sub' }, 'Alertes de vos locations')), alerts.length ? h('div', { class: 'ig-alerts' }, alerts) : h('p', { class: 'muted' }, 'Rien à signaler : tout est à jour.')),
    h('section', { class: 'card' }, h('header', null, h('h2', null, `Échéances de ${monthLong(m.cur)} à encaisser`), h('div', { class: 'right' }, h('a', { class: 'btn sm', href: '#/finances' }, 'Toutes les échéances'))),
      todo.length ? h('table', { class: 'tbl ig-tbl' }, h('tbody', null, todo.slice(0, 10).map((e) => h('tr', null,
        h('td', null, h('b', null, e.ten.nom), h('span', { class: 'sub' }, shortLot(e.ten.lot))), h('td', { class: 'r num' }, mad(e.reste), h('span', { class: 'sub' }, `sur ${mad(e.du)}`)),
        h('td', null, statutPill(e.statut)), h('td', { class: 'r' }, isMine(e.ten) ? echeanceActions(e, { compact: true }) : null)))))
        : h('p', { class: 'muted' }, 'Tous les loyers du mois sont encaissés 🎉')),
    h('h3', { class: 'ig-h3' }, 'Rentabilité de vos biens'), ...[rentab].flat().filter((x) => !(x && x.classList && x.classList.contains('ih-chips')))];
}
