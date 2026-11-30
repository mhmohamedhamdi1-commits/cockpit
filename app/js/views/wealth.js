import { h, icon, eur, money, pct, fmtDate, sum, clear, monthLabel, parseAmount, num2, CUR_CODES, curSym } from '../util.js';
import { S, ops, upsert, del, rateToEur, isSimple } from '../state.js';
import { lineChart } from '../charts.js';
import { modal, field, select, confirmBox, empty, toast } from '../ui.js';
import { kpi, delta } from './common.js';
import { portfolioNow, ensureQuotes, valueAt, netWorthParts, eligibleAccounts, comptesAt } from '../market.js';
import { donut, PALETTE } from '../charts.js';
import { isPerso, isPro } from '../edition.js';

export function advLabel() { return 'la répartition du patrimoine'; }
export function meta() { return { title: 'Patrimoine', sub: 'Soldes de tes comptes à chaque relevé', immoToggle: false }; }

const rate = (cur) => rateToEur(cur);
function byDate() {
  const m = new Map();
  const ok = new Set(eligibleAccounts().map((a) => a.nom));   // seuls les comptes existants (et pas un projet immobilier) comptent
  for (const s of S.data.snapshots.filter((x) => ok.has(x.compte))) { const e = m.get(s.date) || { date: s.date, total: 0, items: new Map() }; e.total += s.soldeEur; e.items.set(s.compte, s); m.set(s.date, e); }
  return [...m.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}
function lastAndPrev(compte) {
  const l = S.data.snapshots.filter((s) => s.compte === compte).sort((a, b) => (a.date < b.date ? 1 : -1));
  return [l[0], l[1]];
}

function openSnapshotForm() {
  const date = h('input', { type: 'date', value: S.today });
  const accs = [...S.data.accounts].sort((a, b) => a.ordre - b.ordre);
  const inputs = accs.map((a) => { const [l] = lastAndPrev(a.nom); return { a, el: h('input', { type: 'text', inputmode: 'decimal', placeholder: l ? num2(l.solde).replace(/ /g, ' ') : '0', value: '', class: 'num', 'aria-label': `Solde ${a.nom}` }), last: l }; });
  const tot = h('b', { class: 'num' });
  const upd = () => { tot.textContent = eur(sum(inputs, (x) => { const v = x.el.value.trim() === '' ? (x.last ? x.last.solde : 0) : parseAmount(x.el.value); return v * rate(x.a.devise); })); };
  inputs.forEach((x) => x.el.addEventListener('input', upd)); upd();
  const go = async () => {
    const list = [];
    for (const x of inputs) {
      const raw = x.el.value.trim(); const v = raw === '' ? (x.last ? x.last.solde : null) : parseAmount(raw);
      if (v == null) continue;
      const ex = S.data.snapshots.find((s) => s.date === date.value && s.compte === x.a.nom);
      list.push(upsert('snapshot', { id: ex ? ex.id : 0, date: date.value, compte: x.a.nom, solde: v, devise: x.a.devise }));
    }
    if (!list.length) return toast('Saisis au moins un solde.', 'error');
    if (await ops(list, 'Relevé enregistré')) m.close();
  };
  const m = modal({ title: 'Nouveau relevé de soldes', sub: 'Laisse vide un compte inchangé : le dernier solde est reporté', width: 520,
    body: [field('Date du relevé', date), h('div', { class: 'relist' }, inputs.map((x) => h('label', { class: 'relrow' },
      h('span', { class: 'rel-name' }, h('b', null, x.a.nom),
        h('small', null, h('i', { class: 'rel-dot ' + (x.a.dispo === 'Oui' ? 'ok' : 'lock') }), x.a.dispo === 'Oui' ? 'Disponible' : 'Bloqué', x.last ? ` · dernier ${money(x.last.solde, x.a.devise, 2)}` : '')),
      h('span', { class: 'rel-amt' + (curSym(x.a.devise).length > 1 ? ' long' : '') }, x.el, h('em', null, curSym(x.a.devise))))))],
    footer: [h('span', null, 'Total : ', tot), h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary lg', onClick: go }, 'Enregistrer le relevé')] });
}

function openAccounts() {
  const rows = [...S.data.accounts].sort((a, b) => a.ordre - b.ordre).map((a) => ({ ...a }));
  const removed = [];
  const box = h('div');
  const draw = () => {
    clear(box);
    box.append(h('div', { class: 'acclist' }, h('div', { class: 'acc-head', 'aria-hidden': 'true' }, h('span', null, 'Compte'), h('span', null, 'Devise'), h('span', null, 'Disponible'), h('span')),
      rows.map((r, i) => {
        const n = h('input', { type: 'text', value: r.nom, placeholder: 'Nom du compte', 'aria-label': 'Nom du compte' }); n.addEventListener('input', () => { r.nom = n.value; });
        const d = select(CUR_CODES, r.devise, { 'aria-label': 'Devise' }); d.addEventListener('change', () => { r.devise = d.value; });
        // Disponible : Oui / Non (un compte « Non » = épargne bloquée ou placée, exclue du disponible)
        const seg = h('div', { class: 'seg sm acc-dispo', role: 'radiogroup', 'aria-label': 'Disponible ?' }, ['Oui', 'Non'].map((v) => {
          const btn = h('button', { type: 'button', role: 'radio', class: r.dispo === v ? 'on' : '', 'aria-checked': String(r.dispo === v), title: v === 'Oui' ? 'Argent disponible' : 'Bloqué / placé' }, v);
          btn.addEventListener('click', () => { r.dispo = v; seg.querySelectorAll('button').forEach((x) => { const on = x === btn; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); }); });
          return btn;
        }));
        return h('div', { class: 'accrow' }, h('div', { class: 'acc-name' }, n), d, seg,
          h('button', { type: 'button', class: 'btn sm ghost danger acc-del', 'aria-label': `Supprimer ${r.nom || 'ce compte'}`, onClick: () => { if (r.id) removed.push(r.id); rows.splice(i, 1); draw(); } }, icon('trash', 14)));
      })), h('button', { class: 'btn sm', style: { marginTop: '10px' }, onClick: () => { rows.push({ id: 0, nom: '', devise: 'EUR', dispo: 'Oui', ordre: rows.length + 1 }); draw(); } }, icon('plus', 14), 'Ajouter un compte'),
      h('div', { class: 'note', style: { marginTop: '10px' } }, 'Disponible « Non » = argent bloqué ou placé (caution, épargne bloquée…) : compté dans le patrimoine, pas dans le disponible.'));
  };
  draw();
  const m = modal({ title: 'Mes comptes', width: 600, body: [box],
    footer: [h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary lg', onClick: async () => {
      const list = removed.map((id) => del('account', id));
      rows.filter((r) => r.nom.trim()).forEach((r, i) => list.push(upsert('account', { ...r, nom: r.nom.trim(), ordre: i + 1 })));
      if (await ops(list, 'Comptes enregistrés')) m.close();
    } }, 'Enregistrer')] });
}

export function render() {
  ensureQuotes();
  const dates = byDate();
  const pf = portfolioNow(), bourse = pf.total.value || 0;   // la valeur du portefeuille de bourse est ajoutée AUTOMATIQUEMENT (cours du marché)
  if (!dates.length && !bourse) return h('div', { class: 'card' }, empty('Aucun relevé de soldes', 'Enregistre les soldes de tes comptes (une fois par mois suffit) pour suivre ton patrimoine.',
    h('button', { class: 'btn primary', onClick: openSnapshotForm }, icon('plus', 16), 'Premier relevé')));
  const last = dates[dates.length - 1], prev = dates[dates.length - 2];
  const nw0 = netWorthParts();
  const dispo = nw0.liquide, comptes = nw0.comptes, immo = nw0.immo, total = nw0.global;   // patrimoine total = comptes + bourse + immobilier (ma part), comme sur l'accueil
  const bAt = (date) => (S.data.ordres && S.data.ordres.length ? valueAt(date) : 0);
  const prevTotal = prev ? comptesAt(prev.date) + bAt(prev.date) + immo : null;
  const d = prev ? total - prevTotal : 0;
  const kpis = h('div', { class: 'kpis' },
    kpi({ title: 'Patrimoine total', ic: 'bank', value: eur(total), sub: [h('span', null, `comptes ${eur(comptes)} + bourse ${eur(bourse)} + immobilier ${eur(immo)}`)] }),
    kpi({ title: 'Disponible', ic: 'wallet', value: eur(dispo), sub: [h('span', null, pct(total ? dispo / total : 0) + ' du patrimoine')] }),
    kpi({ title: 'Bloqué / placé', ic: 'key', value: eur(total - dispo), sub: [h('span', null, bourse || immo ? `dont bourse ${eur(bourse)} et immobilier ${eur(immo)}` : 'Actions, caution, prêts…')] }),
    kpi({ title: 'Évolution', ic: 'chart', value: prev ? h('span', { class: d >= 0 ? 'pos' : 'neg' }, (d >= 0 ? '+' : '') + eur(d)) : '—', sub: [prev ? delta(total, prevTotal) : null, h('span', null, prev ? `depuis le ${fmtDate(prev.date)}` : 'Fais un 2ᵉ relevé pour voir l’évolution')] }));

  let pts = dates.filter((x) => x.date.slice(0, 7) >= S.period.from && x.date.slice(0, 7) <= S.period.to);
  if (pts.length < 2) pts = dates;
  const series = pts.map((p) => ({ t: new Date(p.date).getTime(), y: comptesAt(p.date) + bAt(p.date) + immo, label: fmtDate(p.date).replace(/^\d+ /, ''), full: fmtDate(p.date) }));
  if (last && S.today > last.date) series.push({ t: new Date(S.today).getTime(), y: total, label: 'Aujourd’hui', full: `Aujourd’hui (${fmtDate(S.today)})` });
  const chart = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Évolution du patrimoine'), h('span', { class: 'sub' }, `${series.length} point${series.length > 1 ? 's' : ''}${bourse ? ' · bourse incluse' : ''}`)),
    series.length > 1 ? lineChart({ points: series })
      : h('div', { class: 'empty' }, h('b', null, 'Un seul relevé pour l’instant'), 'Fais un relevé chaque fin de mois : la courbe apparaîtra automatiquement.'));

  const eligible = new Set(eligibleAccounts().map((a) => a.nom));
  const accs = [...S.data.accounts].filter((a) => eligible.has(a.nom)).sort((a, b) => a.ordre - b.ordre);
  const rows = accs.map((a) => {
    const [l, p] = lastAndPrev(a.nom);
    const dv = l && p ? l.soldeEur - p.soldeEur : null;
    return h('tr', null, h('td', null, a.nom, l ? h('span', { class: 'sub' }, fmtDate(l.date)) : null), h('td', null, a.dispo === 'Oui' ? h('span', { class: 'pill good' }, 'Disponible') : h('span', { class: 'pill mute' }, 'Bloqué / placé')),
      h('td', { class: 'r num' }, l ? money(l.solde, a.devise, 2) : '—'), h('td', { class: 'r num' }, l ? eur(l.soldeEur) : '—'),
      h('td', { class: 'r num ' + (dv > 0 ? 'pos' : dv < 0 ? 'neg' : 'muted') }, dv == null ? '—' : (dv > 0 ? '+' : '') + eur(dv)));
  });
  if (bourse) rows.push(h('tr', { class: 'click', onClick: () => { location.hash = '#/bourse'; } }, h('td', null, 'Portefeuille de bourse', h('span', { class: 'sub' }, `${pf.open.length} ligne${pf.open.length > 1 ? 's' : ''} · valorisé aux cours du marché`)), h('td', null, h('span', { class: 'pill info' }, 'Automatique')),
    h('td', { class: 'r num' }, eur(bourse)), h('td', { class: 'r num' }, eur(bourse)), h('td', { class: 'r num ' + (pf.total.latent >= 0 ? 'pos' : 'neg') }, `${pf.total.latent >= 0 ? '+' : ''}${eur(pf.total.latent)} latent`)));
  for (const p of nw0.immoList) rows.push(h('tr', isPerso ? {} : { class: 'click', onClick: () => { location.hash = '#/immo'; } }, h('td', null, `${p.nom} (ma part ${Math.round(p.part * 100)} %)`, h('span', { class: 'sub' }, `${p.estimee ? 'valeur estimée' : 'prix de revient'} ${Math.round(p.valeurMad).toLocaleString('fr-FR')} MAD${p.detteMad ? ` − dettes ${Math.round(p.detteMad).toLocaleString('fr-FR')}` : ''} + trésorerie du projet`)), h('td', null, h('span', { class: 'pill info' }, 'Automatique')),
    h('td', { class: 'r num' }, '—'), h('td', { class: 'r num' }, eur(p.mineEur)), h('td', { class: 'r num muted' }, '—')));
  const ignored = S.data.accounts.filter((a) => !eligible.has(a.nom));
  const tbl = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Mes comptes'), isPro ? h('span', { class: 'sub' }, 'lecture seule — les relevés se saisissent dans Finance') : h('div', { class: 'right' }, h('button', { class: 'btn sm', onClick: openAccounts }, icon('sliders', 14), 'Gérer les comptes'), h('button', { class: 'btn primary', onClick: openSnapshotForm }, icon('plus', 16), 'Nouveau relevé'))),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Compte'), h('th', null, 'Statut'), h('th', { class: 'r' }, 'Solde'), h('th', { class: 'r' }, 'En euros'), h('th', { class: 'r' }, 'Variation'))),
      h('tbody', null, rows),
      h('tfoot', null, h('tr', null, h('td', { colspan: 3 }, 'Patrimoine total'), h('td', { class: 'r num' }, eur(total)), h('td')))),
    ignored.length ? h('div', { class: 'note', style: { marginTop: '8px' } }, `Non compté ici : ${ignored.map((a) => a.nom).join(', ')} — le projet immobilier est déjà compté une seule fois dans la ligne « ma part ».`) : null);
  const nwp = netWorthParts();
  const classes = [['Liquidités (comptes disponibles)', nwp.liquide], ['Épargne bloquée / placée', nwp.bloque], ['Bourse (portefeuille)', nwp.bourse], ['Immobilier (ma part)', nwp.immo]].filter(([, v]) => v > 0);
  const items = classes.map(([label, value], i) => ({ label, value, color: PALETTE[i % PALETTE.length] }));
  const allocCard = items.length ? h('div', { class: 'card' }, h('header', null, h('h2', null, 'Répartition du patrimoine'), h('span', { class: 'sub' }, 'par classe d’actifs, immobilier compté à ma part (valeur estimée ou prix de revient)')),
    h('div', { class: 'alloc' }, donut(items, { center: eur(nwp.global) }), h('div', { class: 'legendv' }, items.map((i) => h('div', null, h('i', { style: { background: i.color } }), h('span', null, i.label), h('b', { class: 'num' }, pct(i.value / (nwp.global || 1)) + ' · ' + eur(i.value))))))) : null;
  const posCard = isPerso && pf.open.length ? h('div', { class: 'card' }, h('header', null, h('h2', null, 'Ma bourse'), h('span', { class: 'sub' }, 'positions aux cours du marché'), h('div', { class: 'right' }, h('a', { class: 'btn sm ghost', href: '#/bourse' }, 'Ouvrir ma bourse', icon('right', 14)))),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Titre'), h('th', { class: 'r' }, 'Valeur'), h('th', { class: 'r' }, 'Plus-value latente'))),
      h('tbody', null, pf.open.map((p) => h('tr', null, h('td', null, p.nom || p.symbole, h('span', { class: 'sub' }, `${p.symbole}${p.compte ? ' · ' + p.compte : ''}`)), h('td', { class: 'r num' }, eur(p.value ?? p.cost)),
        h('td', { class: 'r num ' + (p.latent > 0 ? 'pos' : p.latent < 0 ? 'neg' : 'muted') }, p.latent == null ? '—' : `${p.latent >= 0 ? '+' : ''}${eur(p.latent)}${p.latentPct != null ? ` (${p.latentPct >= 0 ? '+' : ''}${pct(p.latentPct)})` : ''}`)))),
      h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td', { class: 'r num' }, eur(bourse)), h('td', { class: 'r num ' + (pf.total.latent >= 0 ? 'pos' : 'neg') }, `${pf.total.latent >= 0 ? '+' : ''}${eur(pf.total.latent)}`))))) : null;
  if (isSimple()) { if (allocCard) allocCard.classList.add('adv'); return [kpis, tbl, posCard, chart, allocCard]; }
  if (posCard) return [kpis, chart, allocCard, tbl, posCard];
  return [kpis, chart, allocCard, tbl];
}
