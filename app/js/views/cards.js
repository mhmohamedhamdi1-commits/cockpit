// Cartes partagées par les accueils Finance (perso) et Finance Immo : alertes « À faire », Cashflow (formule de l'Excel),
// santé financière et comparaison. (Anciennement dans dashboard.js, dont le reste appartenait à l'application complète supprimée.)
import { h, icon, eur, pct, monthLong, monthLabel, addMonths, fmtDate, mad, sum } from '../util.js';
import { S, ops, action, upsert, partOf, immoProjets, assocOpts, emit, ensureRoleCat } from '../state.js';
import * as core from '../core.js';
import { scoreRing } from '../charts.js';
import { modal, confirmBox, empty, segmented } from '../ui.js';
import { portfolioNow, sectorOf } from '../market.js';
import { partnerBalances, capitalRecovery, occupancy } from '../immo-calc.js';
import { openTxForm } from '../txform.js';
import { alertVisible, ED, allowsActivity } from '../edition.js';

// ---------- alertes (logique partagée avec les notifications : core.js) ----------
export function computeAlerts() {
  return core.computeAlerts(S).filter(alertVisible).map((a) => {
    if (!String(a.id).startsWith('recurrents:')) return a;
    const miss = core.missingRecurring(S, a.id.split(':')[1]).filter((r) => allowsActivity(r.activite || 'Perso'));   // seulement les récurrents de cette application
    return miss.length ? { ...a, title: `${miss.length} opération${miss.length > 1 ? 's' : ''} récurrente${miss.length > 1 ? 's' : ''} à générer` } : null;
  }).filter(Boolean).map((a) => (a.action ? { ...a, act: async () => { await ops([action(a.action.key, { month: a.action.month, activites: ED.activities })], 'Opérations récurrentes ajoutées'); } } : a));
}
export function badge() { try { return computeAlerts().filter((a) => a.kind === 'bad' || a.kind === 'warn').length; } catch { return 0; } }


// ---------- Cashflow (formule de ton Excel, ligne CashFlow) ----------
// Aucun contrôle ni alerte : le disponible en banque est affiché à titre d'information et la différence est calculée à la
// date du relevé (mêmes opérations des deux côtés). On peut ajouter une vraie opération d'ajustement pour s'aligner.
export function cashCalcCard({ onDone } = {}) {
  const rc = core.cashflowCalc(S);
  const head = h('header', null, h('h2', null, 'Cashflow'), h('span', { class: 'sub' }, 'somme des résultats des mois précédents + résultat du mois en cours (formule de ton Excel)'));
  if (rc.status !== 'ok') return h('div', { class: 'card' }, head, h('div', { class: 'infobox' }, rc.reason), h('div', { class: 'row-actions', style: { marginTop: '10px' } }, h('button', { class: 'btn', type: 'button', onClick: () => openTxForm() }, icon('plus', 15), 'Nouvelle opération')));
  const sg = (v, d = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${eur(Math.abs(v), d)}`;
  const row = (label, value, sub, cls = '') => h('div', { class: 'cashrow ' + cls }, h('div', null, h('b', null, label), sub ? h('span', { class: 'sub' }, sub) : null), h('div', { class: 'num v' }, value));
  const mois = monthLong(rc.month), b = rc.bank;
  const calc = h('div', { class: 'cashlist' },
    row(`Résultats cumulés jusqu’à fin ${monthLong(addMonths(rc.month, -1))}`, eur(rc.precedent), `somme des mois depuis ${monthLabel(rc.depuis)}`),
    row(`+ Revenus de ${mois}`, h('span', { class: 'pos' }, sg(rc.revenus)), `opérations datées jusqu’au ${fmtDate(S.today)}`),
    row('− Dépenses', sg(-rc.depenses), 'courantes et exceptionnelles'),
    row('− Projets & investissements', sg(-rc.invest), 'immobilier, bourse, ma société…'),
    row('− Impôts', sg(-rc.impots)),
    row(`= Cashflow au ${fmtDate(S.today)}`, h('b', null, eur(rc.value, 2)), `résultat de ${mois} : ${sg(rc.resultatMois)}`, 'total'));
  const futur = rc.futur.n ? h('div', { class: 'note', style: { marginTop: '8px' } }, `${rc.futur.n} opération${rc.futur.n > 1 ? 's' : ''} de ${mois} datée${rc.futur.n > 1 ? 's' : ''} après aujourd’hui (${sg(rc.futur.net)}) : ${rc.futur.n > 1 ? 'elles seront comptées' : 'elle sera comptée'} à ${rc.futur.n > 1 ? 'leur' : 'sa'} date.`) : null;
  let bankPart;
  if (!b) bankPart = h('div', { class: 'note', style: { marginTop: '10px' } }, 'Fais un relevé de tes soldes pour voir la différence avec ta banque.');
  else {
    const d = rc.diff, nul = Math.abs(d) < 0.005;
    bankPart = [
      h('div', { class: 'cashsep' }, `Différence avec ta banque (relevé du ${fmtDate(b.date)})`),
      h('div', { class: 'cashlist' },
        row('Disponible en banque', eur(b.disponible, 2), `comptes disponibles · relevé du ${fmtDate(b.date)}`),
        row(`Cashflow au ${fmtDate(b.date)}`, eur(rc.calcAtBank, 2), 'mêmes opérations que le relevé (jusqu’à sa date)'),
        row('= Différence', h('b', null, nul ? eur(0, 2) : sg(d, 2)), nul ? 'aucune différence' : d > 0 ? 'plus en banque que calculé : un revenu non saisi ?' : 'moins en banque que calculé : une dépense non saisie ?', 'total')),
      rc.after ? h('div', { class: 'note', style: { marginTop: '8px' } }, `${rc.after} opération${rc.after > 1 ? 's' : ''} saisie${rc.after > 1 ? 's' : ''} après le ${fmtDate(b.date)} ${rc.after > 1 ? 'ne sont' : 'n’est'} pas dans la différence (le relevé ne ${rc.after > 1 ? 'les' : 'la'} contient pas encore).`) : null,
      h('details', { class: 'details' }, h('summary', null, icon('right', 14), 'Détail du disponible par compte'),
        h('table', { class: 'tbl' }, h('tbody', null, b.comptes.map((c) => h('tr', null, h('td', null, c.compte, h('span', { class: 'sub' }, fmtDate(c.date))), h('td', { class: 'r num' }, eur(c.solde, 2))))))),
      nul ? null : h('div', { class: 'row-actions', style: { marginTop: '10px' } },
        h('button', { class: 'btn', type: 'button', title: 'Ajoute un revenu ou une dépense égal à la différence, daté du relevé', onClick: () => addAdjustment(rc, onDone) }, icon('plus', 15), `Ajouter ${d > 0 ? 'un revenu' : 'une dépense'} d’ajustement de ${eur(Math.abs(d), 2)}`)),
    ];
  }
  return h('div', { class: 'card' }, head, calc, futur, bankPart,
    h('div', { class: 'row-actions', style: { marginTop: '10px' } }, h('a', { class: 'btn ghost', href: '#/wealth', onClick: () => onDone && onDone() }, icon('bank', 15), 'Nouveau relevé'), h('a', { class: 'btn ghost', href: '#/ops', onClick: () => onDone && onDone() }, 'Voir les opérations')));
}
// Ajustement : une VRAIE opération Perso (revenu si la banque a plus, dépense sinon), datée du relevé, de catégorie de rôle « ajustement ». Elle compte partout comme les autres ; on la modifie ou la supprime dans Opérations si on retrouve la cause.
async function addAdjustment(rc, onDone) {
  const d = rc.diff, sens = d > 0 ? 'Revenu' : 'Dépense', montant = Math.round(Math.abs(d) * 100) / 100;
  // catégorie portant le rôle « ajustement » (créée au besoin) : son libellé est libre
  const { cat, pre } = ensureRoleCat('Perso', sens, 'ajustement', { categorie: 'Ajustement de trésorerie', groupe: 'Autres', nature: 'Courant', icone: '⚖️', code: sens === 'Revenu' ? 'perso.rev.ajustement' : 'perso.dep.ajustement' });
  if (!(await confirmBox(`Ajouter ${sens === 'Revenu' ? 'un revenu' : 'une dépense'} de ${eur(montant, 2)} au ${fmtDate(rc.bank.date)}, catégorie « ${cat.categorie} » ?\n\nC’est une vraie opération : le cashflow sera aligné sur ta banque. Si tu retrouves l’opération oubliée, modifie ou supprime cet ajustement dans Opérations.`, { ok: 'Ajouter', title: 'Opération d’ajustement' }))) return;
  const list = [...pre];
  list.push(upsert('tx', { date: rc.bank.date, activite: 'Perso', sens, categorie: cat.categorie, categorieCode: cat.code, libelle: `Ajustement sur le relevé du ${fmtDate(rc.bank.date)}`, montant, devise: 'EUR', taux: 0, nature: 'Courant', note: 'Créée depuis le cashflow pour s’aligner sur le disponible en banque' }));
  if (await ops(list, 'Ajustement ajouté') && onDone) onDone();
}


// ---------- Santé financière : selon le filtre (Tout / Perso / Immobilier / Bourse) ----------
const SCOPE_LABEL = { Tout: 'toutes les activités', Perso: 'perso', Immobilier: 'immobilier', Bourse: 'bourse' };
function healthOpts() {
  const projets = immoProjets();
  const main = [...projets].sort((a, b) => S.data.tx.filter((t) => t.projetId === b.id).length - S.data.tx.filter((t) => t.projetId === a.id).length)[0];
  let balances = null, capital = null;
  if (main) { try { balances = partnerBalances(S, main, assocOpts(main)); capital = capitalRecovery(S, main); } catch (e) { console.error(e); } }
  return { projets, partOf, occupancy, balances, capital, pf: portfolioNow(), sectorOf};
}
const fmtVal = (i) => (i.fmt === 'pct' ? pct(i.value) : i.fmt === 'mois' ? `${i.value.toFixed(1).replace('.', ',')} mois` : i.fmt === 'delta' ? `${i.value >= 0 ? '+' : ''}${pct(i.value)}` : i.fmt === 'mad' ? mad(i.value) : i.fmt === 'money' ? eur(i.value) : String(i.value));
const fg = (g) => String(g).replace('.', ',');
const DOT = { good: 'var(--good)', warn: 'var(--warn)', bad: 'var(--crit)' };
const LEVEL = { good: 'Bon', warn: 'À surveiller', bad: 'À corriger' };

function indicatorRow(i) {
  return h('div', { class: 'hi ' + i.level },
    h('i', { style: { background: DOT[i.level] } }),
    h('div', null, h('b', null, i.label, ' ', h('span', { class: 'hv' }, fmtVal(i))), h('span', { class: 'sub' }, i.text),
      i.level !== 'good' && i.advice ? h('span', { class: 'advice' }, icon('info', 13), 'Conseil : ' + i.advice) : null));
}

function openScoreExplain(hl) {
  const g = hl.explain.grades;
  const rows = hl.domains.flatMap((d) => d.indicators.map((i) => h('tr', null, h('td', null, d.name), h('td', null, i.label), h('td', { class: 'r num' }, fmtVal(i)),
    h('td', null, h('span', { class: 'pill ' + (i.level === 'good' ? 'good' : i.level === 'warn' ? 'warn' : 'bad') }, LEVEL[i.level])), h('td', { class: 'r num' }, i.points))));
  const dom = hl.domains.map((d) => h('tr', null, h('td', null, h('b', null, d.name)), h('td', null, `${d.indicators.length} indicateur${d.indicators.length > 1 ? 's' : ''}`), h('td', { class: 'r num' }, h('b', null, `${d.score} / 100`)), h('td', null, d.label)));
  const bands = hl.explain.bands.map(([l, r, lv]) => h('span', { class: 'pill ' + lv }, `${l} · ${r}`));
  modal({ title: `Comment est calculé ton score de ${hl.score} / 100 ?`, width: 720, body: [
    h('p', { class: 'sec' }, `Chaque indicateur reçoit une note : ${g.good} points s’il est vert, ${g.warn} s’il est orange, ${g.bad} s’il est rouge. Le score d’un domaine est la moyenne de ses indicateurs${hl.domains.length > 1 ? ' ; le score global est la moyenne des domaines (chacun compte autant)' : ''}. Ici : ${hl.explain.nIndicators} indicateur${hl.explain.nIndicators > 1 ? 's' : ''} sur ${hl.explain.nDomains} domaine${hl.explain.nDomains > 1 ? 's' : ''}.`),
    h('div', { class: 'legend', style: { flexWrap: 'wrap', gap: '6px' } }, bands),
    hl.domains.length > 1 ? h('table', { class: 'tbl' }, h('tbody', null, dom)) : null,
    h('div', { class: 'grp' }, 'Détail indicateur par indicateur'),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Domaine'), h('th', null, 'Indicateur'), h('th', { class: 'r' }, 'Valeur'), h('th', null, 'État'), h('th', { class: 'r' }, 'Points'))), h('tbody', null, rows)),
    hl.actions.length ? [h('div', { class: 'grp' }, 'Pour gagner des points'), h('div', { class: 'actions' }, hl.actions.slice(0, 6).map((a) => h('div', { class: 'act' }, h('b', null, `+${fg(a.gain)} pt${a.gain > 1 ? 's' : ''}`), h('div', null, h('b', null, a.label), h('span', { class: 'sub' }, a.advice)))))]
      : h('div', { class: 'infobox' }, 'Tous les indicateurs sont au vert : rien à corriger.'),
    h('div', { class: 'note' }, 'Un score est un repère, pas un jugement : seuls les indicateurs pour lesquels tu as des données sont comptés. Il est recalculé à chaque changement.')],
  footer: [h('span', { class: 'sp' })] });
}

export function healthCard() {
  const scope = S.activity;
  const hl = core.financialHealth(S, { scope, ...healthOpts() });
  const head = h('header', null, h('h2', null, 'Santé financière'), h('span', { class: 'sub' }, `${SCOPE_LABEL[scope] || ''} · 12 derniers mois`),
    hl.score != null ? h('div', { class: 'right' }, h('button', { class: 'btn sm ghost', type: 'button', onClick: () => openScoreExplain(hl) }, icon('info', 14), 'Comprendre mon score')) : null);
  if (hl.score == null) {
    return h('div', { class: 'card' }, head, empty('Pas encore d’indicateur', scope === 'Bourse' ? 'Ajoute des titres dans Bourse pour voir la santé du portefeuille.' : 'Ajoute des opérations pour calculer ton score.'));
  }
  const multi = hl.domains.length > 1;
  const body = hl.domains.map((d) => h('div', { class: 'hgroup' },
    multi ? h('div', { class: 'grp hgrp' }, h('i', { class: 'adot ' + d.name }), d.name, h('span', { class: 'hgs ' + d.level }, `${d.score}/100`)) : null,
    h('div', { class: 'hind' }, d.indicators.map(indicatorRow))));
  const top = hl.actions.slice(0, 3);
  return h('div', { class: 'card' }, head,
    h('div', { class: 'health' }, scoreRing(hl.score, hl.level), h('div', null, h('div', { class: 'hlabel ' + hl.level }, hl.label, h('span', { class: 'hscore' }, ` ${hl.score} / 100`)),
      h('div', { class: 'muted' }, scope === 'Perso' || scope === 'Tout' ? `Revenus ${eur(hl.monthlyRev)}/mois · dépenses ${eur(hl.monthlyDep)}/mois` : `${hl.explain.nIndicators} indicateurs analysés`),
      h('div', { class: 'muted' }, `Score = moyenne de ${hl.explain.nIndicators} indicateur${hl.explain.nIndicators > 1 ? 's' : ''} (vert 100 · orange 60 · rouge 20)`))),
    top.length ? h('div', { class: 'hnext' }, h('b', null, 'À améliorer en priorité'), top.map((a) => h('div', null, h('span', { class: 'gain' }, `+${fg(a.gain)} pt${a.gain > 1 ? 's' : ''}`), h('b', null, a.label), ` — ${a.advice}`))) : h('div', { class: 'hnext ok' }, icon('check', 14), 'Tous les indicateurs sont au vert.'),
    body);
}

// ---------- Où je me situe (France / Maroc / monde) ----------
let CMP = null;
import('../compare.js').then((m) => { CMP = m; if (S.route === 'dashboard') emit(); }).catch(() => { /* module absent */ });
export function compareCard() {
  if (!CMP || !CMP.compareIncome) return null;
  // revenu annuel net des 12 derniers mois complets (perso, hors investissements) ; patrimoine = dernier relevé + portefeuille de bourse
  const cur = S.today.slice(0, 7), from = addMonths(cur, -12);
  const rev = sum(S.data.tx.filter((t) => t.activite === 'Perso' && t.nature === 'Courant' && t.sens === 'Revenu' && t.date.slice(0, 7) >= from && t.date.slice(0, 7) < cur), (t) => t.montantEur);
  const dep = sum(S.data.tx.filter((t) => t.activite === 'Perso' && t.nature === 'Courant' && t.sens === 'Dépense' && t.date.slice(0, 7) >= from && t.date.slice(0, 7) < cur), (t) => t.montantEur);
  const last = S.data.snapshots.reduce((m, x) => (x.date > m ? x.date : m), '');
  const cash = last ? sum(S.data.snapshots.filter((x) => x.date === last), (x) => x.soldeEur) : 0;
  const pf = portfolioNow();
  const wealth = cash + (pf.total.value || 0);
  const fx = { MAD: S.P.taux, USD: S.fx.USD || 0.92 };
  const st = S.cmpPpp ? { ppp: true } : { ppp: false };
  if (!(rev > 0) && !(wealth > 0)) return null;
  const inc = rev > 0 ? CMP.compareIncome(rev, { fx, ...st }) : null, wea = wealth > 0 ? CMP.compareWealth(wealth, { fx, ...st }) : null;
  const rate = rev > 0 ? Math.max(-1, (rev - dep) / rev) : null;
  const sav = rate != null && CMP.compareSavings ? CMP.compareSavings(rate) : null;
  const cell = (r) => h('div', { class: 'cmpcell' }, h('div', { class: 'cmpfl' }, r.flag, ' ', r.label),
    h('div', { class: 'cmptop' }, r.topPct <= 50 ? `Top ${r.topPct < 1 ? '< 1' : r.topPct < 10 ? r.topPct.toFixed(1).replace('.', ',') : Math.round(r.topPct)} %` : `${Math.round(r.percentile * 100)} %`),
    h('div', { class: 'cmpsub' }, r.topPct <= 50 ? 'de la population (les plus aisés)' : 'de la population est en dessous de toi'),
    h('div', { class: 'cmpbar', title: `Tu dépasses ${Math.round(r.percentile * 100)} % de la population` }, h('i', { style: { width: Math.max(2, Math.min(100, r.percentile * 100)) + '%' } })),
    h('div', { class: 'cmpmed' }, r.ratioToMedian >= 10 ? `${Math.round(r.ratioToMedian)} × la médiane` : `${r.ratioToMedian.toFixed(1).replace('.', ',')} × la médiane`));
  const block = (title, sub, res) => res ? h('div', { class: 'cmpblock' }, h('div', { class: 'cmphead' }, h('b', null, title), h('span', { class: 'sub' }, sub)), h('div', { class: 'cmprow' }, res.zones.map(cell))) : null;
  return h('div', { class: 'card' }, h('header', null, h('h2', null, 'Où je me situe'), h('span', { class: 'sub' }, 'toi face à la population de la France, du Maroc et du monde'),
    h('div', { class: 'right' }, segmented([{ value: 'nom', label: 'Nominal' }, { value: 'ppp', label: 'Pouvoir d’achat' }], S.cmpPpp ? 'ppp' : 'nom', (v) => { S.cmpPpp = v === 'ppp'; emit(); }, 'sm'))),
    block('Revenus', `${eur(rev)} nets sur 12 mois`, inc), block('Patrimoine', `${eur(wealth)} (comptes + bourse)`, wea),
    sav ? h('div', { class: 'cmpsave' }, h('b', null, 'Taux d’épargne'), ' ', pct(rate), ' ', h('span', { class: 'sub' }, sav.zones.filter((z) => z.rate != null).map((z) => `${z.flag} ${z.in} : ${pct(z.rate, 1)} (${z.diffPts >= 0 ? '+' : ''}${String(z.diffPts).replace('.', ',')} pts)`).join(' · '))) : null,
    inc ? h('div', { class: 'note' }, CMP.explain(inc), ' ', 'Sources : INSEE (2024), HCP (2019, médiane estimée), Banque mondiale (2024), UBS Global Wealth (2022). Ton revenu net individuel est comparé à un revenu par personne : repère indicatif, pas une mesure exacte.') : null);
}

