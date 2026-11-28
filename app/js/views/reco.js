// Écran « Recommandations » : que faire de mon argent ? Plan d'action chiffré, bourse (consensus des analystes, replis temporaires,
// introductions en bourse), immobilier locatif (où investir, analyse d'annonce, capacité d'achat), startups et assistant IA.
// Les règles sont dans ../reco.js (pur, testé) ; les données de marché viennent de la fonction serveur « bourse » (cache 12 h)
// et l'assistant IA de la fonction « conseil » (clé gratuite de l'utilisateur). Rien ici n'est un conseil réglementé.
import { h, icon, eur, money, pct, sum, clear, parseAmount, addMonths, fmtDate, num0 } from '../util.js';
import { S, emit, ops, setParam } from '../state.js';
import { sb } from '../supa.js';
import { segmented, select, toast, pill, empty } from '../ui.js';
import { kpi } from './common.js';
import { donut, seriesChart, PALETTE } from '../charts.js';
import { cashflowSeries } from '../core.js';
import { netWorthParts, portfolioNow, ensureQuotes, sectorOf, call, SECTEURS_FR } from '../market.js';
import { tmiEstimee } from './impot.js';
import { planArgent, PROFILS, HYPOTHESES, analyseTitre, meilleuresIdees, replisTemporaires, diagnosticPortefeuille, scoreIpo,
  analyseAnnonce, classerZones, capaciteAchat, liensAnnonces, PLATEFORMES, REGLES_STARTUPS } from '../reco.js';
import { FOURNISSEURS } from '../ia.js';
import IMMO from '../reco-immo-data.js';

export function meta() { return { title: 'Recommandations', sub: 'Que faire de ton argent : plan, bourse, immobilier, startups et assistant IA', period: false, immoToggle: false }; }
export function badge() { return 0; }

const two = (lg, sh) => [h('span', { class: 'lg' }, lg), h('span', { class: 'sh' }, sh)];
const TABS = [{ value: 'plan', label: two('Mon plan', 'Plan') }, { value: 'bourse', label: 'Bourse' }, { value: 'immo', label: two('Immobilier', 'Immo') }, { value: 'startups', label: 'Startups' }, { value: 'ia', label: two('Assistant IA', 'IA') }];
const st = { tab: 'plan', ana: {}, anaAt: 0, anaLoading: false, ideas: null, ideasLoading: false, ideasErr: '', ipos: null, iposLoading: false, iposErr: '',
  ia: { config: undefined, loading: false, busy: false, answer: '', meta: '', err: '', question: '' }, news: null, newsLoading: false,
  zf: { pays: '', ville: '', tri: 'net' }, cap: null, ann: null };
export function onArgs(a) { if (a.tab && TABS.some((t) => t.value === a.tab)) { st.tab = a.tab; emit(); } }
const rerender = () => { if (S.route === 'reco') emit(); };
const median = (a) => { if (!a.length) return 0; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };

// ---------- paramètres (enregistrés dans les paramètres du compte) ----------
const param = (k, d = '') => { const p = (S.data.params || []).find((x) => x.cle === k); return p && p.valeur !== '' ? p.valeur : d; };
const saveParam = (k, v) => ops([setParam(k, v)]);
function savedAnnonces() { try { return JSON.parse(param('reco_annonces', '[]')) || []; } catch { return []; } }

// ---------- données de l'application → entrées du moteur ----------
export function inputs() {
  const nw = netWorthParts();
  const cur = S.today.slice(0, 7), from = addMonths(cur, -12), to = addMonths(cur, -1);
  const ser = cashflowSeries(S.data.tx.filter((t) => t.activite === 'Perso'), { upTo: to }).filter((m) => m.month >= from);
  const n = Math.max(1, ser.length);
  const rev = sum(ser, (m) => m.revenus) / n, dep = sum(ser, (m) => m.depenses + m.impotsDeduits) / n, inv = sum(ser, (m) => m.invest) / n;
  const depMed = median(ser.map((m) => m.depenses + m.impotsDeduits));   // dépenses « typiques » : la médiane ignore les mois exceptionnels
  const salaireAnnuel = sum(S.data.tx.filter((t) => t.activite === 'Perso' && t.sens === 'Revenu' && t.categorie === 'Salaire & primes' && t.date.slice(0, 7) >= from && t.date.slice(0, 7) <= to), (t) => t.montantEur) * (12 / n);
  const pf = portfolioNow();
  const positions = pf.open.map((p) => ({ symbole: p.symbole, nom: p.nom, type: p.type, valeur: p.value ?? p.cost, secteur: sectorOf(p), compte: p.compte, latentPct: p.latentPct }));
  const diag = diagnosticPortefeuille(positions);
  const pea = sum(pf.open.filter((p) => p.compte === 'PEA'), (p) => p.cost);
  const lim = addMonths(cur, 24);
  const besoins = sum((S.data.objectifs || []).filter((o) => o.actif !== 'Non' && o.echeance && o.echeance.slice(0, 7) >= cur && o.echeance.slice(0, 7) <= lim), (o) => Math.max(0, (Number(o.cible) || 0) - (Number(o.depart) || 0)) * (o.devise === 'MAD' ? (S.P.taux || 0.092) : 1));
  const tmi = tmiEstimee();
  return { nw, positions, diag, i: { liquide: nw.liquide, bloque: nw.bloque, bourse: nw.bourse, immo: nw.immo, depMensuelles: depMed || dep, depMoyennes: dep, revMensuels: rev, epargneMensuelle: rev - dep, investMensuel: inv,
    salaireAnnuel, tmi, profil: param('reco_profil', 'equilibre'), moisPrecaution: Number(param('reco_mois_precaution', '6')), besoinsCourtTerme: besoins, pea,
    concentration: diag.concentration, aEtf: positions.length ? diag.aEtf : undefined }, nMois: ser.length };
}
export function plan() { const x = inputs(); return { ...x, p: planArgent(x.i) }; }

// Carte « Ton argent » pour le tableau de bord
// Action du moment (la première qui n'est pas déjà « OK ») : affichée dans « À faire » sur l'accueil
export function topAction() { try { return plan().p.actions.find((y) => y.kind !== 'good') || null; } catch { return null; } }
export function dashboardCard() {
  let x; try { x = plan(); } catch { return null; }
  const a = x.p.actions.find((y) => y.kind !== 'good') || x.p.actions[0];
  if (!a) return null;
  return h('div', { class: 'card reco-teaser' }, h('header', null, h('h2', null, icon('bulb', 17), 'Que faire de ton argent ?'), h('a', { class: 'btn sm', href: '#/reco' }, 'Mon plan', icon('right', 14))),
    h('div', { class: 'reco-act ' + a.kind }, h('b', null, a.titre), h('small', null, a.texte)));
}

// ---------- éléments communs ----------
const sigPill = (r) => h('span', { class: 'pill ' + r.kind }, r.label);
const pctS = (v, d = 0) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${pct(v, d)}`);
const loadingBox = (t) => h('div', { class: 'reco-loading' }, h('span', { class: 'spin' }), t);
const note = (t) => h('div', { class: 'note' }, t);
const disclaimer = () => note('Recommandations automatiques et pédagogiques, calculées à partir de tes données et de sources publiques : elles ne remplacent pas un conseiller en investissement agréé. Les performances passées ne préjugent pas des performances futures.');

// =====================================================================================
// 1. Mon plan
// =====================================================================================
function renderPlan() {
  const x = plan(), p = x.p;
  const precOk = Math.min(1, x.i.liquide / Math.max(1, p.precautionCible));
  const kpis = h('div', { class: 'kpis' },
    kpi({ title: 'Disponible', ic: 'wallet', value: eur(x.i.liquide), sub: [h('span', null, 'comptes disponibles (dernier relevé)')] }),
    kpi({ title: 'Épargne de précaution', ic: 'key', value: eur(p.precautionCible), sub: [h('span', null, h('span', { class: p.precautionManque ? 'neg' : 'pos' }, p.precautionManque ? `il manque ${eur(p.precautionManque)}` : 'couverte'), ` · ${p.mois} mois de dépenses`)] }),
    kpi({ title: 'Argent qui dort', ic: 'alert', value: h('span', { class: p.excedent > 500 ? 'neg' : '' }, eur(p.excedent)), sub: [h('span', null, p.excedent > 500 ? `≈ ${eur(p.manqueAGagner)} de gains manqués par an` : 'rien de significatif')] }),
    kpi({ title: 'Épargne mensuelle', ic: 'trend', value: eur(p.epargne), sub: [h('span', null, x.nMois ? `moyenne ${x.nMois} mois : revenus ${eur(x.i.revMensuels)} − dépenses ${eur(x.i.depMoyennes)}${x.i.investMensuel > 1 ? ` (dont ${eur(x.i.investMensuel)}/mois déjà investis)` : ''}` : 'pas encore assez d’historique')] }));

  const profil = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Mon profil d’investisseur'), h('span', { class: 'sub' }, PROFILS[p.profil].desc)),
    h('div', { class: 'reco-settings' },
      segmented(Object.entries(PROFILS).map(([k, v]) => ({ value: k, label: v.label })), p.profil, (v) => saveParam('reco_profil', v)),
      h('label', { class: 'reco-inline' }, 'Épargne de précaution', select([3, 4, 6, 9, 12].map((m) => ({ value: String(m), label: `${m} mois` })), String(p.mois), { onChange: (e) => saveParam('reco_mois_precaution', e.target.value) })),
      h('span', { class: 'muted reco-tmi' }, x.i.tmi != null ? `Tranche d’impôt estimée : ${Math.round(x.i.tmi * 100)} %` : 'Tranche d’impôt inconnue (renseigne l’écran Impôt)')),
    h('div', { class: 'reco-bar', title: `Épargne de précaution couverte à ${Math.round(precOk * 100)} %` }, h('i', { style: { width: Math.round(precOk * 100) + '%' } })),
    h('div', { class: 'reco-barleg' }, h('span', null, `Précaution ${Math.round(precOk * 100)} %`), h('span', null, `${eur(Math.min(x.i.liquide, p.precautionCible))} / ${eur(p.precautionCible)}`)));

  const actions = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Plan d’action'), h('span', { class: 'sub' }, 'dans l’ordre de priorité')),
    h('ol', { class: 'reco-actions' }, p.actions.map((a, i) => h('li', { class: 'reco-act ' + a.kind }, h('span', { class: 'n' }, i + 1), h('div', null, h('b', null, a.titre), h('small', null, a.texte))))));

  const items = p.allocation.map((a, i) => ({ label: a.label, value: Math.max(a.montant + a.mensuel * 12, 0.0001), color: PALETTE[i % PALETTE.length] }));
  const alloc = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Où placer'), h('span', { class: 'sub' }, `profil ${PROFILS[p.profil].label.toLowerCase()} · ${eur(p.excedent)} aujourd’hui + ${eur(p.mensuelInvesti)} par mois`)),
    h('div', { class: 'reco-alloc' }, donut(items, { center: pct(p.rendementMoyen, 1) + '/an' }),
      h('div', { class: 'reco-poches' }, p.allocation.map((a, i) => h('details', { class: 'reco-poche' },
        h('summary', null, h('i', { style: { background: PALETTE[i % PALETTE.length] } }), h('span', { class: 'nm' }, a.label, h('small', null, a.enveloppe)), h('b', { class: 'num' }, pct(a.pct)),
          h('span', { class: 'num amt' }, a.montant ? eur(a.montant) : '—', h('small', null, a.mensuel ? `+ ${eur(a.mensuel)}/mois` : '')), icon('chevdown', 14)),
        h('div', { class: 'why' }, a.pourquoi, h('div', { class: 'meta' }, pill(a.risque === 'faible' ? 'good' : a.risque === 'moyen' ? 'info' : 'warn', 'Risque ' + a.risque), pill('mute', 'Horizon ' + a.horizon), pill('mute', `≈ ${pct(a.rendement, 1)}/an (hypothèse)`)), a.note ? note(a.note) : null))))));

  const years = p.projection.map((y) => ({ key: String(y.annee), label: y.annee ? `+${y.annee} an${y.annee > 1 ? 's' : ''}` : 'Auj.' }));
  const proj = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Ce que ça change sur 10 ans'), h('span', { class: 'sub' }, 'argent investi selon le plan vs laissé sur un compte (en pouvoir d’achat)')),
    seriesChart({ labels: years, series: [{ name: 'Investi selon le plan', color: 'var(--good)', values: p.projection.map((y) => y.investi) }, { name: 'Laissé sur un compte', color: 'var(--ink-3)', values: p.projection.map((y) => y.dort) }], type: 'line', height: 230, title: 'Projection sur 10 ans' }),
    h('div', { class: 'reco-delta' }, 'Différence estimée dans 10 ans : ', h('b', { class: 'pos num' }, '+' + eur(p.projection[10].investi - p.projection[10].dort)), h('span', { class: 'muted' }, ` (rendement moyen supposé ${pct(p.rendementMoyen, 1)}/an, inflation ${pct(p.h.inflation, 1)})`)));

  return [kpis, actions, profil, alloc, proj, h('div', { class: 'card' }, h('header', null, h('h2', null, 'Hypothèses')),
    note(`Livret A ${pct(HYPOTHESES.livret, 1)}, fonds en euros ${pct(HYPOTHESES.fondsEuro, 1)}, ETF monde ${pct(HYPOTHESES.etf, 1)} (moyenne de long terme, non garantie), SCPI ${pct(HYPOTHESES.scpi, 1)}, inflation ${pct(HYPOTHESES.inflation, 1)} — référence ${HYPOTHESES.maj}. Dépenses typiques = médiane des 12 derniers mois complets (opérations Perso, impôts inclus, investissements exclus) ; épargne mensuelle = revenus moyens − dépenses moyennes. Projets à moins de 2 ans = tes objectifs actifs dont l’échéance tombe dans les 24 mois.`), disclaimer())];
}

// =====================================================================================
// 2. Bourse
// =====================================================================================
async function loadAnalysts(syms) {
  if (st.anaLoading || !syms.length || Date.now() - st.anaAt < 10 * 60e3) return;
  st.anaLoading = true;
  try { const r = await call({ action: 'analysts', symbols: syms }); for (const a of r.items || []) st.ana[a.symbole] = a; st.anaAt = Date.now(); } catch (e) { st.anaErr = e.message; }
  st.anaLoading = false; rerender();
}
async function loadIdeas(force = false) {
  if (st.ideasLoading || (st.ideas && !force)) return;
  st.ideasLoading = true; st.ideasErr = '';
  try { const r = await call({ action: 'ideas' }); st.ideas = r; for (const a of r.items || []) st.ana[a.symbole] = st.ana[a.symbole] || a; } catch (e) { st.ideasErr = e.message; }
  st.ideasLoading = false; rerender();
}
async function loadIpos() {
  if (st.iposLoading || st.ipos) return;
  st.iposLoading = true; st.iposErr = '';
  try { st.ipos = await call({ action: 'ipos' }); } catch (e) { st.iposErr = e.message; }
  st.iposLoading = false; rerender();
}
const curMoney = (v, d) => (v == null ? '—' : money(v, d === 'GBX' ? 'GBP' : d || 'EUR', 2));
function stockRow(a, r, extra = null) {
  return h('details', { class: 'reco-stock' },
    h('summary', null, h('span', { class: 'nm' }, h('b', null, a.nom || a.symbole), h('small', null, `${a.symbole}${a.secteur ? ' · ' + (SECTEURS_FR[a.secteur] || a.secteur) : ''}`)), sigPill(r),
      h('span', { class: 'num up ' + (r.upside == null ? 'muted' : r.upside >= 0 ? 'pos' : 'neg') }, r.upside == null ? '—' : pctS(r.upside), h('small', null, 'potentiel')),
      extra, icon('chevdown', 14)),
    h('div', { class: 'why' }, h('ul', null, r.raisons.map((t) => h('li', null, t))),
      h('div', { class: 'meta' }, pill('mute', `Cours ${curMoney(a.prix, a.devise)}`), a.cible ? pill('mute', `Objectif ${curMoney(a.cible, a.devise)} (${curMoney(a.cibleBasse, a.devise)} → ${curMoney(a.cibleHaute, a.devise)})`) : null,
        a.per ? pill('mute', `PER ${a.per.toFixed(1).replace('.', ',')}`) : null, a.rendementDiv ? pill('mute', `Dividende ${pct(a.rendementDiv, 1)}`) : null,
        a.tendance ? pill('mute', `Avis : ${a.tendance.achatFort + a.tendance.achat} achat · ${a.tendance.conserver} conserver · ${a.tendance.vente + a.tendance.venteForte} vente`) : null)));
}
function renderBourseTab() {
  ensureQuotes();
  const x = inputs();
  const held = x.positions.map((p) => p.symbole);
  setTimeout(() => { loadAnalysts(held); loadIdeas(); loadIpos(); }, 0);
  const totalPf = sum(x.positions, (p) => p.valeur);
  // mon portefeuille
  const mine = x.positions.length ? h('div', { class: 'card' }, h('header', null, h('h2', null, 'Mon portefeuille'), h('span', { class: 'sub' }, `${x.positions.length} ligne${x.positions.length > 1 ? 's' : ''} · ${eur(totalPf)}`)),
    h('div', { class: 'reco-diag' }, x.diag.points.map((pt) => h('div', { class: 'reco-act ' + pt.kind }, h('small', null, pt.texte)))),
    st.anaLoading && !Object.keys(st.ana).length ? loadingBox('Lecture du consensus des analystes…') : null,
    h('div', { class: 'reco-stocks' }, x.positions.map((p) => {
      const a = st.ana[p.symbole] || { symbole: p.symbole, nom: p.nom, nbAnalystes: 0 };
      const r = p.type === 'ETF' || p.type === 'Fonds' ? { signal: 'conserver', label: 'Socle : conserver', kind: 'good', upside: null, raisons: ['ETF / fonds diversifié : à conserver et alimenter chaque mois (pas de consensus d’analystes pour un ETF)'] }
        : analyseTitre({ ...a, nom: a.nom || p.nom }, { detenu: true, poids: totalPf ? p.valeur / totalPf : 0 });
      return stockRow({ ...a, nom: a.nom || p.nom }, r, h('span', { class: 'num w muted' }, pct(totalPf ? p.valeur / totalPf : 0), h('small', null, 'du portefeuille')));
    })))
    : h('div', { class: 'card' }, empty('Pas encore de portefeuille', 'Ajoute tes ordres dans l’écran Bourse pour obtenir un avis sur chaque ligne.', h('a', { class: 'btn', href: '#/bourse' }, 'Aller à la Bourse')));
  // idées
  const items = (st.ideas && st.ideas.items) || [];
  const ideas = meilleuresIdees(items, new Set(held), 10), replis = replisTemporaires(items, 8);
  const ideasCard = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Actions à acheter selon les analystes'), h('span', { class: 'sub' }, items.length ? `${items.length} grandes valeurs analysées (France, Europe, États-Unis)` : '')),
    st.ideasLoading && !items.length ? loadingBox('Analyse de 80 grandes valeurs… (jusqu’à 1 minute la première fois de la journée)') : null,
    st.ideasErr ? note('Service des analystes indisponible pour le moment : ' + st.ideasErr) : null,
    items.length ? (ideas.length ? h('div', { class: 'reco-stocks' }, ideas.map((a) => stockRow(a, a))) : note('Aucune action ne remplit tous les critères aujourd’hui (consensus achat, potentiel de 15 % et plus, entreprise rentable).')) : null,
    st.ideas && !st.ideas.complet ? note('Analyse partielle : le reste des valeurs sera lu au prochain affichage.') : null,
    note('Critères : consensus « achat » (note ≤ 2/5) d’au moins 3 analystes, objectif de cours moyen 15 % ou plus au-dessus du cours, entreprise rentable. Source : consensus publié sur Yahoo Finance, mis à jour toutes les 12 h.'));
  const replisCard = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Chutes temporaires à étudier'), h('span', { class: 'sub' }, 'en baisse de 20 % ou plus sur 1 an, mais toujours recommandées')),
    items.length ? (replis.length ? h('div', { class: 'reco-stocks' }, replis.map((a) => stockRow(a, a, h('span', { class: 'num w neg' }, pctS(a.drawdown), h('small', null, 'vs plus haut'))))) : note('Aucun repli marqué parmi les valeurs suivies en ce moment.')) : (st.ideasLoading ? loadingBox('Recherche des replis…') : null),
    note('Une action qui a chuté peut continuer de baisser : vérifie la raison de la baisse (résultats, secteur, procès) et entre en plusieurs fois.'));
  // IPO
  const ip = st.ipos;
  const ipoRow = (y, upcoming) => { const s = scoreIpo(y); return h('div', { class: 'reco-ipo' }, h('div', { class: 'nm' }, h('b', null, y.nom), h('small', null, [y.symbole, y.place, upcoming ? (y.date ? 'prévue le ' + fmtDate(y.date) : '') : (y.date ? 'introduite le ' + fmtDate(y.date) : '')].filter(Boolean).join(' · '))),
    h('div', { class: 'tags' }, s.tags.map((t) => h('span', { class: 'chip' }, t))), h('small', { class: 'muted' }, s.conseil)); };
  const ipoCard = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Introductions en bourse (IPO)'), h('span', { class: 'sub' }, ip ? ip.source : '')),
    st.iposLoading ? loadingBox('Lecture du calendrier des IPO…') : null, st.iposErr ? note('Calendrier indisponible : ' + st.iposErr) : null,
    ip ? [h('h3', { class: 'reco-h3' }, 'À venir'), ip.aVenir.length ? ip.aVenir.slice(0, 8).map((y) => ipoRow(y, true)) : note('Aucune introduction annoncée pour les prochaines semaines.'),
      h('h3', { class: 'reco-h3' }, 'Récentes'), ip.recentes.length ? ip.recentes.map((y) => ({ y, s: scoreIpo(y) })).sort((a, b) => b.s.score - a.s.score).slice(0, 10).map(({ y }) => ipoRow(y, false)) : note('Aucune introduction récente.')] : null,
    note('Les IPO sont très volatiles les premiers mois. Pour l’Europe (Euronext Paris), surveille aussi les annonces dans l’onglet Actualités.'));
  return [mine, ideasCard, replisCard, ipoCard, disclaimer()];
}

// =====================================================================================
// 3. Immobilier
// =====================================================================================
const tauxMad = () => S.P.taux || 0.092;
const zl = (r) => (r.zone && r.zone !== r.ville && !r.zone.startsWith(r.ville) ? `${r.ville} — ${r.zone}` : r.zone || r.ville);
function renderImmoTab() {
  const x = inputs(), p = planArgent(x.i);
  if (!st.cap) st.cap = { revenus: Math.round(x.i.revMensuels || 0), apport: Math.round((p.excedent || 0) / 100) * 100, taux: 3.5, duree: 20, charges: 0 };
  const c = st.cap;
  const cap = capaciteAchat({ revenusMensuels: c.revenus, chargesCredit: c.charges, apport: c.apport, taux: c.taux / 100, duree: c.duree });
  const capOut = h('div', { class: 'reco-capout' });
  const num = (k, label, suffix, step = '1') => { const el = h('input', { type: 'number', inputmode: 'decimal', step, value: String(c[k]), 'aria-label': label }); el.addEventListener('change', () => { c[k] = Number(el.value) || 0; rerender(); }); return h('label', { class: 'reco-num' }, h('span', null, label), h('span', { class: 'in' }, el, h('em', null, suffix))); };
  capOut.append(h('div', null, h('small', null, 'Budget total'), h('b', { class: 'num' }, eur(cap.budget))), h('div', null, h('small', null, 'Emprunt possible'), h('b', { class: 'num' }, eur(cap.emprunt))), h('div', null, h('small', null, 'Mensualité max (35 %)'), h('b', { class: 'num' }, eur(cap.mensMax))));
  const capCard = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Ma capacité d’achat'), h('span', { class: 'sub' }, 'taux d’endettement 35 %, pour un achat locatif à crédit')),
    h('div', { class: 'reco-form' }, num('revenus', 'Revenus nets mensuels', '€'), num('charges', 'Crédits en cours (mensualités)', '€'), num('apport', 'Apport', '€'), num('taux', 'Taux du crédit', '%', '0.05'), num('duree', 'Durée', 'ans')), capOut,
    note('Les loyers futurs comptent en partie (70 %) pour la banque : la capacité réelle est souvent un peu plus élevée. Au Maroc, les banques prêtent aux MRE jusqu’à 70 à 80 % du prix.'));

  // zones
  const z = st.zf;
  const villes = [...new Set(IMMO.zones.filter((y) => !z.pays || y.pays === z.pays).map((y) => y.ville))].sort((a, b) => a.localeCompare(b));
  const rows = classerZones(IMMO.zones, { pays: z.pays, ville: villes.includes(z.ville) ? z.ville : '', budgetEur: cap.budget, tauxMad: tauxMad(), surface: 50, tri: z.tri });
  const top = rows.filter((r) => r.accessible).slice(0, 3);
  const zoneCard = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Où investir ? Rendements locatifs'), h('span', { class: 'sub' }, `${IMMO.zones.length} marchés · données ${IMMO.maj}`)),
    h('div', { class: 'reco-filters' },
      segmented([{ value: '', label: 'Tous' }, { value: 'Maroc', label: 'Maroc' }, { value: 'France', label: 'France' }], z.pays, (v) => { z.pays = v; z.ville = ''; rerender(); }, 'sm'),
      select([{ value: '', label: 'Toutes les villes' }, ...villes.map((v) => ({ value: v, label: v }))], villes.includes(z.ville) ? z.ville : '', { onChange: (e) => { z.ville = e.target.value; rerender(); }, 'aria-label': 'Ville' }),
      segmented([{ value: 'net', label: 'Meilleur rendement' }, { value: 'prix', label: 'Moins cher' }], z.tri, (v) => { z.tri = v; rerender(); }, 'sm')),
    top.length ? h('div', { class: 'reco-top' }, top.map((r, i) => h('div', { class: 'reco-topz' }, h('span', { class: 'rk' }, i + 1), h('b', null, zl(r)), h('span', { class: 'num big pos' }, pct(r.net, 1), h('small', null, ' net estimé')), h('small', { class: 'muted' }, r.commentaire),
      h('div', { class: 'links' }, liensAnnonces(r).map((l) => h('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.label, icon('link', 12))))))) : note('Aucun marché accessible avec ce budget pour 50 m² : ajuste l’apport ou la durée.'),
    h('div', { class: 'reco-ztable' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Marché'), h('th', { class: 'r' }, 'Prix /m²'), h('th', { class: 'r' }, 'Loyer /m²'), h('th', { class: 'r' }, 'Brut'), h('th', { class: 'r' }, 'Net estimé'), h('th', null, 'Demande'), h('th', { class: 'r' }, '50 m² ≈'), h('th', null, 'Annonces'))),
      h('tbody', null, rows.map((r) => h('tr', { class: r.accessible ? '' : 'dim' }, h('td', null, h('b', null, zl(r)), h('span', { class: 'sub' }, r.commentaire)),
        h('td', { class: 'r num' }, money(r.prixM2, r.devise)), h('td', { class: 'r num' }, money(r.loyerM2, r.devise)), h('td', { class: 'r num' }, pct(r.brut, 1), r.courteDureeBrut ? h('span', { class: 'sub' }, `courte durée ${String(r.courteDureeBrut).replace('.', ',')} %`) : null),
        h('td', { class: 'r num pos' }, pct(r.net, 1)), h('td', null, pill(r.tension === 'forte' ? 'good' : r.tension === 'faible' ? 'warn' : 'info', r.tension), h('span', { class: 'sub' }, 'risque ' + r.risque)),
        h('td', { class: 'r num' }, eur(r.prixEur)), h('td', null, h('div', { class: 'links' }, liensAnnonces(r).slice(0, 2).map((l) => h('a', { href: l.url, target: '_blank', rel: 'noopener' }, l.label))))))))),
    note(IMMO.avertissement + ' Net estimé = brut après charges, taxe foncière ou TSC, vacance et entretien, avant impôt sur le revenu.'));

  return [capCard, renderAnnonce(cap), zoneCard, disclaimer()];
}

// ---------- analyseur d'annonce ----------
function renderAnnonce(cap) {
  if (!st.ann) st.ann = { url: '', zone: 'casa-maarif', prix: 1500000, surface: 80, loyer: 0, fraisPct: 6, travaux: 0, chargesAn: 3600, taxeAn: 0, vacanceMois: 1, gestionPct: 0, apport: 300000, taux: 4.5, duree: 20, courteDuree: false };
  const a = st.ann;
  const zone = IMMO.zones.find((z) => z.id === a.zone) || null;
  const dev = zone ? zone.devise : 'EUR';
  const res = analyseAnnonce({ ...a, fraisPct: a.fraisPct / 100, gestionPct: a.gestionPct / 100, taux: a.taux / 100 }, zone);
  const field = (k, label, suffix, opts = {}) => {
    const el = h('input', { type: opts.type || 'number', inputmode: opts.type ? undefined : 'decimal', step: opts.step || 'any', value: a[k] === 0 && opts.blankZero ? '' : String(a[k] ?? ''), placeholder: opts.ph || '', 'aria-label': label });
    el.addEventListener('change', () => { a[k] = opts.type ? el.value : (parseAmount(el.value) || 0); rerender(); });
    return h('label', { class: 'reco-num' + (opts.wide ? ' wide' : '') }, h('span', null, label), h('span', { class: 'in' }, el, suffix ? h('em', null, suffix) : null));
  };
  const zoneSel = select(IMMO.zones.map((z) => ({ value: z.id, label: zl(z) })), a.zone, { 'aria-label': 'Quartier' });
  zoneSel.addEventListener('change', () => { const z = IMMO.zones.find((y) => y.id === zoneSel.value); a.zone = zoneSel.value; if (z) { a.fraisPct = z.pays === 'Maroc' ? 6 : 8; } a.loyer = 0; rerender(); });
  const cd = h('input', { type: 'checkbox', checked: a.courteDuree }); cd.addEventListener('change', () => { a.courteDuree = cd.checked; rerender(); });
  const m = (v) => money(v, dev);
  const out = h('div', { class: 'reco-annres' },
    h('div', { class: 'verdict ' + res.verdict.kind }, h('b', null, res.verdict.label), h('span', null, `${pct(res.net, 1)} net · ${pct(res.brut, 1)} brut`)),
    h('div', { class: 'reco-kv' },
      h('div', null, h('small', null, 'Coût total (frais inclus)'), h('b', { class: 'num' }, m(res.cout))),
      h('div', null, h('small', null, 'Loyer retenu'), h('b', { class: 'num' }, m(res.loyer) + '/mois'), a.loyer ? null : h('small', { class: 'muted' }, 'estimé au loyer du quartier')),
      h('div', null, h('small', null, 'Mensualité (assurance incluse)'), h('b', { class: 'num' }, m(res.mensualite))),
      h('div', null, h('small', null, 'Cash-flow mensuel'), h('b', { class: 'num ' + (res.cashflow >= 0 ? 'pos' : 'neg') }, (res.cashflow >= 0 ? '+' : '') + m(res.cashflow))),
      h('div', null, h('small', null, 'Rendement de l’apport (an 1)'), h('b', { class: 'num' }, res.rendementApport == null ? '—' : pct(res.rendementApport, 1))),
      h('div', null, h('small', null, 'Prix /m² vs quartier'), h('b', { class: 'num' }, res.prixM2 ? m(res.prixM2) : '—'), res.ecartPrix != null ? h('small', { class: res.ecartPrix <= 0 ? 'pos' : 'neg' }, `${pctS(res.ecartPrix)} vs ${m(zone.prixM2)}`) : null)),
    res.forts.length ? h('ul', { class: 'reco-pros' }, res.forts.map((t) => h('li', { class: 'pos' }, t))) : null,
    res.faibles.length ? h('ul', { class: 'reco-pros' }, res.faibles.map((t) => h('li', { class: 'neg' }, t))) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'button', onClick: async () => {
      const list = savedAnnonces().filter((y) => !(a.url && y.url === a.url));
      list.unshift({ id: Date.now(), date: S.today, ...a, verdict: res.verdict.label, kind: res.verdict.kind, net: res.net, cashflow: res.cashflow, devise: dev, zoneNom: zone ? zl(zone) : '' });
      await saveParam('reco_annonces', JSON.stringify(list.slice(0, 30)));
      toast('Annonce ajoutée à ta liste');
    } }, icon('plus', 15), 'Suivre cette annonce')));
  const saved = savedAnnonces();
  const savedBox = saved.length ? h('div', { class: 'reco-saved' }, h('h3', { class: 'reco-h3' }, 'Mes annonces suivies'), saved.map((y) => h('div', { class: 'reco-sv' },
    h('div', { class: 'nm' }, h('b', null, y.zoneNom || 'Annonce'), h('small', null, `${money(y.prix, y.devise)} · ${y.surface} m² · ajoutée le ${fmtDate(y.date)}`), y.url ? h('a', { href: y.url, target: '_blank', rel: 'noopener' }, 'Voir l’annonce', icon('link', 12)) : null),
    h('span', { class: 'pill ' + y.kind }, y.verdict),
    h('div', { class: 'num kpi2' }, h('b', null, pct(y.net, 1) + ' net'), h('small', { class: y.cashflow >= 0 ? 'pos' : 'neg' }, `${y.cashflow >= 0 ? '+' : ''}${money(y.cashflow, y.devise)}/mois`)),
    h('div', { class: 'acts' }, h('button', { class: 'btn sm ghost', type: 'button', title: 'Recharger dans l’analyseur', 'aria-label': 'Recharger dans l’analyseur', onClick: () => { st.ann = { ...st.ann, ...y }; rerender(); } }, icon('edit', 14)),
      h('button', { class: 'btn sm ghost danger', type: 'button', 'aria-label': 'Retirer', onClick: () => saveParam('reco_annonces', JSON.stringify(saved.filter((w) => w.id !== y.id))) }, icon('trash', 14)))))) : null;
  return h('div', { class: 'card' }, h('header', null, h('h2', null, 'Analyser une annonce'), h('span', { class: 'sub' }, 'colle les chiffres d’une annonce (Mubawab, Avito, SeLoger…) : rentabilité immédiate')),
    h('div', { class: 'reco-ann' }, h('div', { class: 'reco-form' },
      field('url', 'Lien de l’annonce (facultatif)', '', { type: 'url', ph: 'https://…', wide: true }),
      h('label', { class: 'reco-num wide' }, h('span', null, 'Quartier (pour comparer au marché)'), zoneSel),
      field('prix', 'Prix affiché', dev), field('surface', 'Surface', 'm²'), field('loyer', 'Loyer mensuel espéré', dev, { blankZero: true, ph: zone ? `≈ ${num0(zone.loyerM2 * (a.surface || 0))} (marché)` : '' }),
      field('fraisPct', 'Frais d’achat (notaire, droits)', '%'), field('travaux', 'Travaux / ameublement', dev), field('chargesAn', 'Charges non récupérables /an', dev), field('taxeAn', 'Taxe foncière ou TSC /an', dev),
      field('vacanceMois', 'Vacance locative', 'mois/an'), field('gestionPct', 'Gestion locative', '%'), field('apport', 'Apport', dev), field('taux', 'Taux du crédit', '%'), field('duree', 'Durée du crédit', 'ans'),
      h('label', { class: 'reco-check' }, cd, 'Location courte durée (Airbnb)')), out), savedBox,
    note('Maroc : frais d’achat ≈ 6 % (droits d’enregistrement 4 %, conservation foncière 1,5 %, notaire), taxe de services communaux 10,5 % de la valeur locative. France : frais de notaire ≈ 7 à 8 % dans l’ancien.'));
}

// =====================================================================================
// 4. Startups & projets
// =====================================================================================
const STARTUP_RX = /\b(l[eè]ve|lev[ée]e de fonds|levée|seed|série [abc]|series [abc]|start-?up|licorne|tour de table|financement participatif|crowdfunding)\b/i;
async function loadNews() {
  if (st.newsLoading || st.news) return;
  st.newsLoading = true;
  try {
    const { data } = await sb.from('actus').select('titre,lien,source,publie,categorie').in('categorie', ['tech', 'finance', 'maroc']).order('publie', { ascending: false }).limit(400);
    st.news = (data || []).filter((n) => STARTUP_RX.test(n.titre)).slice(0, 15);
  } catch { st.news = []; }
  st.newsLoading = false; rerender();
}
function renderStartups() {
  setTimeout(loadNews, 0);
  const nw = netWorthParts();
  const fin = nw.liquide + nw.bloque + nw.bourse;
  const prof = param('reco_profil', 'equilibre');
  const maxPct = prof === 'dynamique' ? 0.1 : prof === 'prudent' ? 0.02 : 0.05;
  const budget = Math.round(fin * maxPct / 100) * 100;
  const head = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Investir dans des startups et des projets'), h('span', { class: 'sub' }, 'fort potentiel, risque de perte totale')),
    h('div', { class: 'reco-kv' }, h('div', null, h('small', null, 'Enveloppe maximale conseillée'), h('b', { class: 'num' }, eur(budget)), h('small', { class: 'muted' }, `${Math.round(maxPct * 100)} % de ton patrimoine financier (profil ${PROFILS[prof] ? PROFILS[prof].label.toLowerCase() : ''})`)),
      h('div', null, h('small', null, 'Ticket conseillé par projet'), h('b', { class: 'num' }, eur(Math.max(100, Math.round(budget / 15 / 50) * 50))), h('small', { class: 'muted' }, 'pour diversifier sur 15 projets'))),
    h('ul', { class: 'reco-rules' }, REGLES_STARTUPS.map((t) => h('li', null, t))));
  const plats = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Plateformes de référence'), h('span', { class: 'sub' }, 'régulées en France ou en Europe')),
    h('div', { class: 'reco-plats' }, PLATEFORMES.map((p) => h('a', { class: 'reco-plat', href: p.url, target: '_blank', rel: 'noopener' }, h('b', null, p.nom, icon('link', 12)), h('small', null, p.type), h('span', { class: 'meta' }, h('span', { class: 'chip' }, p.ticket), h('span', { class: 'chip' }, p.regul))))));
  const news = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Levées de fonds récentes'), h('span', { class: 'sub' }, 'startups qui attirent les investisseurs (flux Maddyness, FrenchWeb, EU-Startups…)')),
    st.newsLoading && !st.news ? loadingBox('Lecture des actualités…') : null,
    st.news && st.news.length ? h('div', { class: 'reco-news' }, st.news.map((n) => h('a', { href: n.lien, target: '_blank', rel: 'noopener' }, h('b', null, n.titre), h('small', null, `${n.source} · ${fmtDate(String(n.publie).slice(0, 10))}`)))) : (st.news ? note('Aucune levée de fonds dans les actualités des derniers jours.') : null));
  return [head, plats, news, disclaimer()];
}

// =====================================================================================
// 5. Assistant IA
// =====================================================================================
async function iaCall(body) {
  const { data, error } = await sb.functions.invoke('conseil', { body });
  if (error) {
    let msg = error.message || 'Assistant indisponible';
    try { const j = await error.context.json(); if (j && j.error) msg = j.error; } catch { /* corps illisible */ }
    throw new Error(msg);
  }
  if (data && data.error) throw new Error(data.error);
  return data;
}
async function loadIa() {
  if (st.ia.loading || st.ia.config !== undefined) return;
  st.ia.loading = true;
  try { const r = await iaCall({ action: 'status' }); st.ia.config = r.config || null; } catch (e) { st.ia.config = null; st.ia.err = e.message; }
  st.ia.loading = false; rerender();
}
// Résumé chiffré envoyé à l'IA (aucun nom, e-mail ni libellé d'opération)
export function contexteIa() {
  const x = plan(), p = x.p, r = (v) => Math.round(v || 0);
  const totalPf = sum(x.positions, (y) => y.valeur);
  return {
    date: S.today, profil: p.profil, patrimoine: { disponible: r(x.i.liquide), epargneBloquee: r(x.i.bloque), bourse: r(x.i.bourse), immobilierMaPart: r(x.i.immo) },
    budget: { revenusMensuelsMoyens: r(x.i.revMensuels), depensesMensuellesMoyennes: r(x.i.depMoyennes), depensesMensuellesTypiques: r(x.i.depMensuelles), epargneMensuelle: r(p.epargne), dejaInvestiParMois: r(x.i.investMensuel) },
    fiscalite: { trancheMarginale: x.i.tmi, residenceFiscale: 'France' },
    plan: { epargnePrecautionCible: p.precautionCible, manquePrecaution: p.precautionManque, argentQuiDort: p.excedent, besoinsMoinsDe2Ans: r(p.besoins), allocation: p.allocation.map((a) => ({ poche: a.label, pct: Math.round(a.pct * 100), aujourdHui: a.montant, parMois: a.mensuel })) },
    portefeuille: x.positions.map((y) => { const a = st.ana[y.symbole]; const s = a ? analyseTitre(a, { detenu: true, poids: totalPf ? y.valeur / totalPf : 0 }) : null; return { titre: y.nom, type: y.type, poidsPct: totalPf ? Math.round((y.valeur / totalPf) * 100) : 0, plusValueLatentePct: y.latentPct != null ? Math.round(y.latentPct * 100) : null, avisAnalystes: s ? s.label : null, potentielPct: s && s.upside != null ? Math.round(s.upside * 100) : null }; }),
    immobilier: (x.nw.immoList || []).map((y) => ({ projet: 'projet locatif au Maroc', maPartPct: Math.round(y.part * 100), valeurMaPartEur: r(y.mineEur) })),
    objectifs: (S.data.objectifs || []).filter((o) => o.actif !== 'Non').map((o) => ({ type: o.type, cible: r(o.cible), devise: o.devise, echeance: o.echeance })),
    meilleuresIdeesBourse: meilleuresIdees(((st.ideas && st.ideas.items) || []), new Set(x.positions.map((y) => y.symbole)), 5).map((a) => ({ titre: a.nom, potentielPct: Math.round(a.upside * 100), analystes: a.nbAnalystes })),
    marchesImmoLesPlusRentables: classerZones(IMMO.zones, { tauxMad: tauxMad() }).slice(0, 6).map((z) => ({ marche: zl(z), netEstimePct: Math.round(z.net * 1000) / 10 })),
  };
}
// Markdown simple → DOM (sans HTML injecté)
export function mdToDom(text) {
  const root = h('div', { class: 'reco-md' });
  let list = null;
  const inline = (s) => s.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part) => (/^\*\*[^*]+\*\*$/.test(part) ? h('b', null, part.slice(2, -2)) : part.replace(/(^|\s)\*([^*]+)\*/g, '$1$2')));
  for (const line of String(text || '').split(/\r?\n/)) {
    const l = line.trimEnd();
    const li = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) { if (!list) { list = h(/^\s*\d/.test(l) ? 'ol' : 'ul'); root.append(list); } list.append(h('li', null, inline(li[1]))); continue; }
    list = null;
    const hd = l.match(/^#{1,4}\s+(.*)$/);
    if (hd) { root.append(h('h3', null, inline(hd[1]))); continue; }
    if (l.trim()) root.append(h('p', null, inline(l)));
  }
  return root;
}
const QUICK = ['Que dois-je faire de mon argent ce mois-ci ?', 'Analyse mon portefeuille de bourse : que vendre, que renforcer ?', 'Avec mon budget, quel investissement immobilier locatif me conseilles-tu (Maroc ou France) ?', 'Comment réduire mes impôts cette année ?', 'Fais-moi un plan pour atteindre l’indépendance financière.'];
function renderIa() {
  setTimeout(loadIa, 0);
  const s = st.ia;
  if (s.config === undefined) return [h('div', { class: 'card' }, loadingBox('Connexion à l’assistant…'))];
  if (!s.config || !s.config.a_cle) {
    let fourn = 'gemini';
    const sel = select(Object.entries(FOURNISSEURS).map(([k, v]) => ({ value: k, label: v.label })), fourn, { 'aria-label': 'Fournisseur' });
    const help = h('div', { class: 'note' });
    const key = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Colle ta clé ici', 'aria-label': 'Clé d’API' });
    const drawHelp = () => { clear(help); const f = FOURNISSEURS[fourn]; help.append(f.aide, ' ', h('a', { href: f.cleUrl, target: '_blank', rel: 'noopener' }, 'Obtenir ma clé gratuite', icon('link', 12))); };
    sel.addEventListener('change', () => { fourn = sel.value; drawHelp(); }); drawHelp();
    const btn = h('button', { class: 'btn primary', type: 'button', onClick: async () => {
      btn.disabled = true; s.err = '';
      try { await iaCall({ action: 'save', fournisseur: fourn, cle: key.value.trim() }); s.config = undefined; toast('Assistant IA activé'); }
      catch (e) { s.err = e.message; }
      btn.disabled = false; rerender();
    } }, icon('check', 15), 'Tester et activer');
    return [h('div', { class: 'card' }, h('header', null, h('h2', null, 'Active ton assistant IA (gratuit)'), h('span', { class: 'sub' }, '2 minutes, une seule fois')),
      h('p', { class: 'muted' }, 'L’assistant lit le résumé chiffré de ta situation (patrimoine, budget, portefeuille, objectifs — jamais tes noms, e-mails ni libellés) et te répond comme un conseiller patrimonial : quoi faire, combien, où et quand. Il utilise ta propre clé gratuite : Google Gemini est conseillé (très performant, offre gratuite).'),
      h('div', { class: 'reco-form' }, h('label', { class: 'reco-num wide' }, h('span', null, 'Fournisseur'), sel), h('label', { class: 'reco-num wide' }, h('span', null, 'Clé d’API'), key)), help,
      s.err ? h('div', { class: 'err' }, s.err) : null, h('div', { class: 'row' }, btn),
      note('La clé est testée puis stockée sur le serveur ; l’application ne peut plus la relire. Le fournisseur reçoit uniquement le résumé chiffré. En offre gratuite, Google peut utiliser les échanges pour améliorer ses modèles : n’y écris pas d’informations personnelles.'))];
  }
  const ta = h('textarea', { rows: 3, placeholder: 'Pose ta question (ex. : j’ai 20 000 € qui dorment, que faire ?)', 'aria-label': 'Question' }, s.question);
  ta.addEventListener('input', () => { s.question = ta.value; });
  const ask = async (q) => {
    if (s.busy) return;
    s.question = q || ta.value; s.busy = true; s.err = ''; s.answer = ''; rerender();
    try {
      if (!st.ideas) await loadIdeas().catch(() => {});
      const r = await iaCall({ action: 'ask', question: s.question, contexte: contexteIa() });
      s.answer = r.texte; s.meta = `${(FOURNISSEURS[r.fournisseur] || {}).label || r.fournisseur} · ${r.modele}`;
      setTimeout(() => { const el = document.querySelector('.reco-answer'); if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80);
    } catch (e) { s.err = e.message; }
    s.busy = false; rerender();
  };
  const f = FOURNISSEURS[s.config.fournisseur] || { label: s.config.fournisseur };
  return [h('div', { class: 'card reco-iacard' }, h('header', null, h('h2', null, icon('sparkle', 17), 'Mon conseiller IA'), h('span', { class: 'sub' }, f.label)),
    h('div', { class: 'reco-quick' }, QUICK.map((q) => h('button', { class: 'cat', type: 'button', disabled: s.busy, onClick: () => ask(q) }, q))),
    h('div', { class: 'reco-ask' }, ta, h('button', { class: 'btn primary', type: 'button', disabled: s.busy, onClick: () => ask() }, icon('send', 15), s.busy ? 'Réflexion…' : 'Demander')),
    s.busy ? loadingBox('L’assistant analyse ta situation…') : null, s.err ? h('div', { class: 'err' }, s.err) : null,
    s.answer ? h('div', { class: 'reco-answer' }, mdToDom(s.answer), h('small', { class: 'muted' }, s.meta)) : null,
    h('div', { class: 'row', style: { marginTop: '12px' } }, h('button', { class: 'btn sm ghost', type: 'button', onClick: async () => { await iaCall({ action: 'delete' }).catch(() => {}); s.config = undefined; s.answer = ''; rerender(); } }, icon('key', 14), 'Changer ou supprimer la clé'))),
  disclaimer()];
}

// =====================================================================================
export function render() {
  const tabs = h('div', { class: 'reco-tabs' }, segmented(TABS, st.tab, (v) => { st.tab = v; history.replaceState(null, '', '#/reco' + (v === 'plan' ? '' : '?tab=' + v)); rerender(); }));
  const body = st.tab === 'bourse' ? renderBourseTab() : st.tab === 'immo' ? renderImmoTab() : st.tab === 'startups' ? renderStartups() : st.tab === 'ia' ? renderIa() : renderPlan();
  return [tabs, ...body];
}
