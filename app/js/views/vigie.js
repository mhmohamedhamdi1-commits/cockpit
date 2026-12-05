// Vigie — brique INDÉPENDANTE de Finance : aide à la décision bourse.
// Vigie propose → vous acceptez ou refusez → vous passez l'ordre VOUS-MÊME chez votre courtier → vous saisissez l'exécution.
// Aucune donnée de Finance n'est lue ni modifiée ; écritures uniquement via l'Edge Function « vigie ».
import { h, icon, money } from '../util.js';
import { emit } from '../state.js';
import { toast, confirmBox, segmented, empty } from '../ui.js';
import { kpi } from './common.js';
import { V, load, act, call, performance, pending } from '../vigie/store.js';
import { lineChart, allocationBars, VG_COLORS } from '../vigie/chart.js';
import { ORDER_STATUSES, DEFAULT_LIMITS } from '../vigie/config.js';
import { feeLabel, getFeeModel } from '../vigie/fees.js';
import { portfolioRisk } from '../vigie/skills/portfolio-risk.js';
import { runChart } from '../vigie/skills/chart.js';
import { runRegime } from '../vigie/skills/regime.js';
import { runTiming } from '../vigie/skills/timing.js';
import { runDecision } from '../vigie/skills/decision.js';
import { runScanner } from '../vigie/skills/scanner.js';
import { runScenarios } from '../vigie/skills/scenarios.js';
import { runReplay } from '../vigie/skills/replay.js';
import { runBacktest } from '../vigie/skills/backtest.js';

export function meta() { return { title: 'Vigie', sub: 'Aide à la décision bourse — vous passez vos ordres vous-même', period: false, immoToggle: false }; }
export function badge() { return pending(); }

// ---------- formats ----------
const m = (v) => (v == null || Number.isNaN(v) ? 'indisponible' : money(v, 'EUR', 2));
const n = (v, d = 2) => (v == null ? 'indisponible' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d }));
const pc = (v) => (v == null ? 'indisponible' : `${v > 0 ? '+' : ''}${Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`);
const cls = (v) => (v == null ? '' : v > 0 ? 'vg-pos' : v < 0 ? 'vg-neg' : '');
const dt = (t) => (t ? new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const ds = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '');
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const STATUS_KIND = { propose: 'info', approuve: 'warn', partiel: 'warn', execute: 'good', refuse: 'mute', expire: 'mute', annule: 'mute' };
const status = (s) => h('span', { class: 'pill ' + (STATUS_KIND[s] || 'mute') }, ORDER_STATUSES[s] || s);
const card = (title, sub, ...kids) => h('section', { class: 'card vg-card' }, h('header', null, h('h2', null, title), sub ? h('div', { class: 'sub' }, sub) : null), ...kids);
const fail = (e) => toast(e.message || String(e), 'error');
const later = (f) => requestAnimationFrame(() => requestAnimationFrame(f));

async function run(action, body, okMsg) {
  try { const r = await act(action, body); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg); return r; } catch (e) { fail(e); return null; }
}

// ---------- rendu principal ----------
export function render() {
  if (!V.loaded && !V.loading && !V.error) load({ init: true });
  if (!V.loaded) {
    return [intro(), V.error ? card('Vigie indisponible', null, h('p', { class: 'vg-neg' }, V.error), h('button', { class: 'btn', onClick: () => load({ init: true }) }, 'Réessayer'))
      : card('Chargement…', 'Lecture de vos données Vigie')];
  }
  if (!V.tab) V.tab = pending() ? 'decider' : 'synthese';
  const P = V.d.orders.filter((o) => o.status === 'propose').length, T = V.d.orders.filter((o) => ['approuve', 'partiel'].includes(o.status)).length;
  const tabs = segmented([
    { value: 'decider', label: `À décider${P + T ? ` (${P + T})` : ''}` }, { value: 'synthese', label: 'Synthèse' }, { value: 'positions', label: 'Positions' },
    { value: 'operations', label: 'Opérations' }, { value: 'analyse', label: 'Analyse' }, { value: 'reglages', label: 'Réglages' },
  ], V.tab, (v) => { V.tab = v; emit(); }, 'vg-tabs');
  const body = { decider, synthese, positions, operations, analyse, reglages }[V.tab]?.() ?? synthese();
  return [intro(), tabs, ...[body].flat()];
}

function intro() {
  const e = V.etat;
  const u = e?.usage;
  return h('div', { class: 'vg-intro' },
    h('div', null, icon('target', 16), h('strong', null, ' Vigie propose, vous décidez.'), ' Aucun ordre n\'est transmis : vous passez vos ordres vous-même chez votre courtier, puis vous les saisissez ici.'),
    h('div', { class: 'vg-muted' }, 'Cours de clôture réels (Alpha Vantage, gratuit) — pas du temps réel', u ? ` · requêtes du jour ${u.utilisees}/${u.budget}` : '', e && !e.cleConfiguree ? ' · clé serveur absente' : '',
      ' · ', h('button', { class: 'btn ghost sm', disabled: V.busy || V.loading, onClick: async () => { const r = await run('rafraichir', {}, (x) => `${x.misAJour?.length ?? 0} valeur(s) mise(s) à jour${x.arret ? ' — ' + x.arret : ''}${x.propositions ? ` · ${x.propositions} proposition(s)` : ''}`); if (r) await load({ init: true }); } }, V.busy ? 'En cours…' : 'Mettre à jour les cours')));
}

// ---------- À décider : propositions + tickets ----------
function decider() {
  const props = V.d.orders.filter((o) => o.status === 'propose');
  const tickets = V.d.orders.filter((o) => ['approuve', 'partiel'].includes(o.status));
  const out = [];
  if (tickets.length) { out.push(h('h3', { class: 'vg-h3' }, `À passer chez votre courtier (${tickets.length})`)); tickets.forEach((o) => out.push(ticketCard(o))); }
  out.push(h('h3', { class: 'vg-h3' }, `Propositions à décider (${props.length})`));
  if (!props.length) out.push(card('Aucune proposition en attente', null, h('p', { class: 'vg-muted' }, 'Vigie analyse vos valeurs chaque soir après la clôture. Les conditions d\'achat ou de vente ne sont pas réunies tous les jours : « ne rien faire » est souvent la bonne réponse. Vous pouvez aussi demander une proposition depuis l\'onglet Analyse.'),
    h('button', { class: 'btn', disabled: V.busy, onClick: () => run('analyser', {}, (r) => `${r.propositions} proposition(s) créée(s)`) }, 'Analyser maintenant')));
  props.forEach((o) => out.push(proposalCard(o)));
  return out;
}

function tradeInfo(o) {
  const a = o.analysis?.achatInfo, s = o.analysis?.venteInfo, p = o.payload;
  if (a) return h('div', { class: 'infobox vg-info' }, h('strong', null, a.rachat ? 'Informations de rachat' : 'Informations d\'achat'), h('dl', { class: 'vg-kv' },
    h('dt', null, 'Zone d\'achat'), h('dd', null, `${m(a.zone?.bas)} – ${m(a.zone?.haut)}`), h('dt', null, 'Prix limite conseillé'), h('dd', null, m(a.prixLimite)),
    h('dt', null, 'Sortie si clôture sous'), h('dd', null, `${m(a.invalidation)} (Vigie vous proposera alors de vendre)`), h('dt', null, 'Objectif indicatif'), h('dd', null, a.objectif ? `${m(a.objectif)} à environ ${a.horizonSeances} séances` : 'non défini'),
    h('dt', null, 'Perte estimée si sortie'), h('dd', null, `${m(a.risqueEnDevise)} (hors écart d'ouverture)`)));
  if (s) return h('div', { class: 'infobox vg-info' }, h('strong', null, 'Informations de vente'), h('dl', { class: 'vg-kv' },
    h('dt', null, 'Prix de revient unitaire'), h('dd', null, m(s.prixRevientUnitaire)), h('dt', null, 'Prix limite conseillé'), h('dd', null, m(p.limitPrice)),
    h('dt', null, 'Résultat estimé'), h('dd', { class: cls(s.resultatEstime) }, `${m(s.resultatEstime)} (frais estimés déduits, avant impôt)`), h('dt', null, 'Titres restants'), h('dd', null, `${s.quantiteRestante} sur ${s.quantiteDetenue}`)));
  return null;
}

function reasons(o) {
  const R = o.reasons || {};
  const list = (t, xs) => (xs?.length ? h('div', null, h('strong', null, t), h('ul', { class: 'vg-ul' }, xs.map((x) => h('li', null, x)))) : null);
  return [h('p', { class: 'vg-muted' }, R.synthese || ''), list('Pour', R.pour), list('Contre', R.contre), list('Risques', R.risques), list('Ce qui ferait changer la conclusion', R.changerait)];
}

function proposalCard(o) {
  const p = o.payload; if (!p) return null;
  const q = V.d.market.quote(p.symbol);
  const amount = p.qty * (p.limitPrice ?? q.price ?? p.refPrice);
  const exp = Date.parse(o.expires_at);
  return h('section', { class: 'card vg-card vg-order' },
    h('div', { class: 'vg-orderhead' }, h('span', { class: 'vg-big' }, h('span', { class: 'vg-' + p.side }, p.side === 'achat' ? 'ACHAT' : 'VENTE'), ` ${p.qty} × ${p.symbol}`), status(o.status)),
    h('dl', { class: 'vg-kv' },
      h('dt', null, 'Valeur'), h('dd', null, `${p.name} — ${p.symbol}${p.isin ? ' · ISIN ' + p.isin : ''}`),
      h('dt', null, 'Type d\'ordre'), h('dd', null, p.type === 'limite' ? `À cours limité : ${m(p.limitPrice)}` : 'Au marché'),
      h('dt', null, 'Dernier cours'), h('dd', null, `${m(q.price)} — ${q.label} (pas du temps réel)`),
      h('dt', null, 'Montant estimé'), h('dd', null, m(amount)), h('dt', null, 'Frais estimés'), h('dd', null, `${m(Math.max(getFeeModel().min, getFeeModel().fixed + amount * getFeeModel().pct / 100))} (${feeLabel()})`),
      h('dt', null, 'Validité'), h('dd', null, `jusqu'au ${dt(exp)}`),
      h('dt', null, 'Version'), h('dd', { class: 'vg-muted' }, `v${o.version} · ${String(o.versionHash || '').slice(0, 10)}…`)),
    tradeInfo(o), h('h4', { class: 'vg-h4' }, 'Pourquoi'), reasons(o),
    h('div', { class: 'vg-actions' },
      h('button', { class: 'btn primary lg', disabled: V.busy, onClick: async () => {
        const ok = await confirmBox(`Accepter : ${p.side === 'achat' ? 'ACHAT' : 'VENTE'} de ${p.qty} ${p.symbol} ${p.type === 'limite' ? 'à cours limité ' + m(p.limitPrice) : 'au marché'} ?\n\nVigie ne transmet rien : vous passerez vous-même cet ordre chez votre courtier, puis vous saisirez ici ce qui a été réellement exécuté. Liquidités, limites et fraîcheur des cours sont revérifiées maintenant.`, { ok: 'J\'accepte', title: 'Accepter la proposition' });
        if (!ok) return;
        const r = await run('accepter', { id: o.id, versionHash: o.versionHash }, 'Acceptée : passez l\'ordre chez votre courtier, puis saisissez l\'exécution');
        if (r) { V.tab = 'decider'; emit(); }
      } }, 'Accepter (je passe l\'ordre moi-même)'),
      h('button', { class: 'btn danger lg', disabled: V.busy, onClick: () => run('refuser', { id: o.id, versionHash: o.versionHash }, 'Proposition refusée') }, 'Refuser')),
    h('details', { class: 'vg-details' }, h('summary', null, 'Modifier ou actualiser (crée une nouvelle version à vérifier)'), editForm(o)));
}

function editForm(o) {
  const p = o.payload;
  const qty = h('input', { type: 'number', min: 1, step: 1, value: p.qty, class: 'vg-in' });
  const lim = h('input', { type: 'number', step: '0.01', value: p.limitPrice ?? '', class: 'vg-in' });
  return h('div', { class: 'vg-row' }, h('label', { class: 'vg-f' }, 'Quantité', qty), p.type === 'limite' ? h('label', { class: 'vg-f' }, 'Prix limite (€)', lim) : null,
    h('button', { class: 'btn sm', onClick: () => run('modifier', { id: o.id, qty: Number(qty.value), limitPrice: p.type === 'limite' ? Number(lim.value) : undefined }, 'Nouvelle version créée : vérifiez-la avant d\'accepter') }, 'Enregistrer'),
    h('button', { class: 'btn sm', onClick: () => run('actualiser', { id: o.id }, 'Cours actualisé : nouvelle version à vérifier') }, 'Actualiser le cours'));
}

function ticketCard(o) {
  const p = o.payload; if (!p) return null;
  const rem = p.qty - Number(o.filled_qty || 0);
  const zh = o.analysis?.achatInfo?.zone?.haut;
  const qty = h('input', { type: 'number', min: 1, max: rem, step: 1, value: rem, class: 'vg-in' });
  const price = h('input', { type: 'number', min: 0, step: '0.0001', value: p.limitPrice ?? '', class: 'vg-in' });
  const fees = h('input', { type: 'number', min: 0, step: '0.01', placeholder: '0', class: 'vg-in' });
  const day = h('input', { type: 'date', value: today(), class: 'vg-in' });
  return h('section', { class: 'card vg-card vg-order vg-ticket' },
    h('div', { class: 'vg-orderhead' }, h('span', { class: 'vg-big' }, h('span', { class: 'vg-' + p.side }, p.side === 'achat' ? 'À ACHETER' : 'À VENDRE'), ` ${rem} × ${p.symbol}`), status(o.status)),
    h('div', { class: 'vg-todo' }, h('strong', null, 'À passer chez votre courtier :'), h('ul', { class: 'vg-ul' },
      h('li', null, `${p.side === 'achat' ? 'Achat' : 'Vente'} de ${rem} titre(s) ${p.name} (${p.symbol}${p.isin ? ', ISIN ' + p.isin : ''})`),
      h('li', null, p.type === 'limite' ? `Ordre à cours limité : ${m(p.limitPrice)} — validité : jour` : 'Ordre au marché (préférez un ordre à cours limité)'),
      p.side === 'achat' && zh ? h('li', null, `Ne pas acheter au-dessus de ${m(zh * 1.01)} : si l'ouverture est plus haute, laissez passer`) : null,
      h('li', null, `Basé sur : ${p.refQuoteLabel}`))),
    tradeInfo(o),
    h('h4', { class: 'vg-h4' }, 'Une fois passé, saisissez ce qui a été réellement exécuté'),
    h('div', { class: 'vg-row' }, h('label', { class: 'vg-f' }, 'Quantité', qty), h('label', { class: 'vg-f' }, 'Prix unitaire (€)', price), h('label', { class: 'vg-f' }, 'Frais (€)', fees), h('label', { class: 'vg-f' }, 'Date', day)),
    h('div', { class: 'vg-actions' },
      h('button', { class: 'btn primary', disabled: V.busy, onClick: () => run('execution', { id: o.id, qty: Number(qty.value), price: Number(price.value), fees: Number(fees.value || 0), day: day.value }, (r) => (r.warnings?.length ? r.warnings.join(' ') : `Exécution enregistrée (${ORDER_STATUSES[r.status].toLowerCase()})`)) }, 'Enregistrer l\'exécution'),
      h('button', { class: 'btn danger', disabled: V.busy, onClick: async () => { if (await confirmBox('Indiquer que cet ordre n\'a pas été passé (ou pas entièrement) ?', { ok: 'Oui, non exécuté' })) run('non_execute', { id: o.id }, 'Noté : non exécutée'); } }, 'Je ne l\'ai pas passé')));
}

// ---------- Synthèse ----------
function synthese() {
  const pf = V.d.portfolio;
  const qts = Object.values(V.d.quotes).filter((q) => q.price).map((q) => q.ts);
  const asOf = qts.length ? dt(Math.min(...qts)) : 'indisponible';
  const perf = performance();
  const chartBox = h('div', { class: 'vg-chartbox' });
  if (perf.series.length > 1) later(() => lineChart(chartBox, { x: perf.series.map((s) => s.day), xfmt: ds, fmt: (v) => money(v, 'EUR', 0), series: [{ name: 'Valeur du portefeuille', color: VG_COLORS.s1, values: perf.series.map((s) => s.value) }, { name: 'Apports nets cumulés', color: VG_COLORS.s2, dash: true, values: perf.series.map((s) => s.netContributions) }] }));
  const meta = (period, fees) => `EUR · ${period} · frais : ${fees} · màj ${asOf}`;
  return [
    h('div', { class: 'kpis vg-kpis' },
      kpi({ title: 'Valeur du portefeuille', value: m(pf.value), sub: meta('au dernier cours de clôture', 'déduits'), ic: 'wallet' }),
      kpi({ title: 'Apports nets', value: m(pf.netContributions), sub: `Versé ${m(pf.deposits)} − retiré ${m(pf.withdrawals)} : ce n'est pas un gain` }),
      kpi({ title: 'Gain hors apports', value: h('span', { class: cls(pf.gain) }, m(pf.gain)), sub: `Réalisé ${m(pf.realized)} · latent ${m(pf.unrealized)}` }),
      kpi({ title: 'Liquidités', value: m(pf.cash), sub: `Frais cumulés ${m(pf.fees)}` })),
    card('Valeur et apports', 'Clôtures quotidiennes : l\'écart entre les deux courbes est votre gain ou votre perte', perf.series.length > 1 ? chartBox : empty('Pas encore d\'historique', 'Déclarez un versement puis saisissez vos opérations.')),
    card('Performance par période', 'Rendement pondéré par le temps (TWR), net de frais, hors effet des versements et retraits',
      h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Période'), h('th', null, 'Depuis'), h('th', { class: 'r' }, 'Rendement'), h('th', { class: 'r' }, 'Gain hors apports'))),
        h('tbody', null, perf.periods.map((p) => h('tr', null, h('td', null, p.periode), h('td', null, p.from === '0000-01-01' ? 'origine' : ds(p.from)), h('td', { class: 'r num ' + cls(p.twrPct) }, pc(p.twrPct)), h('td', { class: 'r num ' + cls(p.gain) }, m(p.gain))))))),
      h('p', { class: 'vg-muted' }, 'Méthode : valeur relevée chaque jour ouvré à la clôture ; un versement ou un retrait est réputé fait en début de journée ; rendement du jour = valeur du soir ÷ (valeur de la veille + flux du jour) − 1, puis chaînage. Un versement ne crée donc ni gain ni perte.')),
    cashCard(),
  ];
}

function cashCard() {
  const amount = h('input', { type: 'number', min: '0.01', step: '0.01', placeholder: 'Montant (€)', class: 'vg-in' });
  const day = h('input', { type: 'date', value: today(), class: 'vg-in' });
  const go = (type) => () => run('versement', { type, amount: Number(amount.value), day: day.value }, type === 'depot' ? 'Versement enregistré' : 'Retrait enregistré');
  return card('Déclarer un versement ou un retrait', 'Vigie ne déplace jamais d\'argent : indiquez ce que vous avez versé sur votre compte courtier (ou retiré)',
    h('div', { class: 'vg-row' }, amount, day, h('button', { class: 'btn', disabled: V.busy, onClick: go('depot') }, 'J\'ai versé'), h('button', { class: 'btn', disabled: V.busy, onClick: go('retrait') }, 'J\'ai retiré')));
}

// ---------- Positions ----------
function positions() {
  const pf = V.d.portfolio;
  const risk = portfolioRisk(pf, V.d.limits);
  const bars = h('div');
  if (risk.disponible && pf.positions.length) later(() => allocationBars(bars, [...risk.poids.map((w) => ({ label: w.symbol, pct: w.pct })), { label: 'Liquidités', pct: risk.liquiditesPct, cash: true }], { limitPct: V.d.limits.maxPositionPct }));
  const rows = pf.positions.map((x) => { const i = V.d.market.instrument(x.symbol); const q = V.d.quotes[x.symbol];
    return h('tr', null, h('td', null, h('strong', null, x.symbol), h('span', { class: 'sub' }, `${i?.name ?? ''} · ${q?.label ?? ''}`)), h('td', { class: 'r num' }, n(x.qty, 0)), h('td', { class: 'r num' }, m(x.avgCost)), h('td', { class: 'r num' }, m(x.price)), h('td', { class: 'r num' }, m(x.value)),
      h('td', { class: 'r num ' + cls(x.unrealized) }, m(x.unrealized), h('span', { class: 'sub' }, pc(x.costBasis ? x.unrealized / x.costBasis * 100 : null))), h('td', { class: 'r' }, pc(x.weightPct).replace('+', '')),
      h('td', { class: 'r' }, h('button', { class: 'btn ghost sm', disabled: V.busy, onClick: () => run('proposer', { symbol: x.symbol }, 'Proposition créée : voir « À décider »').then((r) => { if (r) { V.tab = 'decider'; emit(); } }) }, 'Proposer une vente'))); });
  const cash = h('input', { type: 'number', step: '0.01', placeholder: 'Espèces du relevé', class: 'vg-in' });
  const qtys = Object.fromEntries(pf.positions.map((x) => [x.symbol, h('input', { type: 'number', step: 1, placeholder: String(x.qty), class: 'vg-in vg-sm' })]));
  return [
    card('Positions', `PRU = prix de revient unitaire, frais d'achat inclus · liquidités ${m(pf.cash)}`, pf.positions.length ? h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' },
      h('thead', null, h('tr', null, ...['Valeur', 'Qté', 'PRU', 'Cours', 'Valorisation', 'Latent', 'Poids', ''].map((t, k) => h('th', { class: k ? 'r' : '' }, t)))), h('tbody', null, rows)))
      : empty('Aucune position', 'Saisissez vos positions existantes dans l\'onglet Opérations.')),
    h('div', { class: 'row2e vg-grid2' },
      card('Répartition', `Trait rouge : limite par ligne (${V.d.limits.maxPositionPct} %)`, bars),
      card('Risque et concentration', null, risk.disponible ? h('dl', { class: 'vg-kv' }, h('dt', null, 'Exposition investie'), h('dd', null, `${n(risk.investiPct)} % (limite ${V.d.limits.maxInvestedPct} %)`),
        h('dt', null, 'Plus grosse ligne'), h('dd', null, risk.plusGrosseLigne ? `${risk.plusGrosseLigne.symbol} ${n(risk.plusGrosseLigne.pct)} %` : '—'), h('dt', null, 'Concentration (HHI)'), h('dd', null, `${n(risk.hhi, 0)} / 10 000`)) : h('p', { class: 'vg-muted' }, risk.raison),
        risk.depassements?.length ? h('div', { class: 'infobox vg-warnbox' }, 'Dépassements : ', risk.depassements.join(' ; '), h('div', { class: 'vg-muted' }, 'Un dépassement déclenche une proposition (allègement), jamais un ordre.')) : risk.disponible ? h('span', { class: 'pill good' }, 'Limites respectées') : null)),
    card('Comparer avec mon relevé de courtier', 'Recopiez les espèces et quantités affichées par votre courtier ; laissez vide ce que vous ne contrôlez pas',
      h('div', { class: 'vg-row' }, h('label', { class: 'vg-f' }, 'Espèces (€)', cash), ...pf.positions.map((x) => h('label', { class: 'vg-f' }, x.symbol, qtys[x.symbol])),
        h('button', { class: 'btn', onClick: async () => { try { V.releve = await call('releve', { cash: cash.value, positions: Object.fromEntries(Object.entries(qtys).map(([k, i]) => [k, i.value])) }); emit(); } catch (e) { fail(e); } } }, 'Comparer')),
      V.releve ? (V.releve.ecarts.length ? h('div', { class: 'infobox vg-warnbox' }, h('strong', null, `${V.releve.ecarts.length} écart(s) : `), h('ul', { class: 'vg-ul' }, V.releve.ecarts.map((e) => h('li', null, `${e.type} ${e.symbol ?? ''} : Vigie ${n(e.app)} / relevé ${n(e.releve)} (écart ${n(e.ecart)})`))), 'Corrigez en saisissant l\'opération ou le mouvement manquant.')
        : h('span', { class: 'pill good' }, `Aucun écart (${dt(V.releve.at)})`)) : null),
  ];
}

// ---------- Opérations ----------
function csv(rows, cols) {
  const cell = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s; };
  return '﻿' + [cols.map((c) => c[0]).join(';'), ...rows.map((r) => cols.map((c) => cell(c[1](r))).join(';'))].join('\n');
}
function download(name, text) { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: name }); document.body.append(a); a.click(); a.remove(); }

function operations() {
  const orders = V.d.orders;
  const insts = V.d.market.instruments().filter((i) => i.suivi || V.d.portfolio.positions.some((p) => p.symbol === i.symbol));
  const sym = h('select', { class: 'vg-in' }, insts.map((i) => h('option', { value: i.symbol }, `${i.symbol} — ${i.name}`)));
  const side = h('select', { class: 'vg-in' }, h('option', { value: 'achat' }, 'Achat'), h('option', { value: 'vente' }, 'Vente'));
  const qty = h('input', { type: 'number', min: 1, step: 1, class: 'vg-in vg-sm' });
  const price = h('input', { type: 'number', min: 0, step: '0.0001', class: 'vg-in vg-sm' });
  const fees = h('input', { type: 'number', min: 0, step: '0.01', placeholder: '0', class: 'vg-in vg-sm' });
  const day = h('input', { type: 'date', value: today(), class: 'vg-in' });
  const send = async (confirm = false) => {
    try { await act('saisie', { symbol: sym.value, side: side.value, qty: Number(qty.value), price: Number(price.value), fees: Number(fees.value || 0), day: day.value, confirm }); toast('Opération enregistrée'); }
    catch (e) { if (e.code === 'CHECK' && await confirmBox(e.message + '\n\nEnregistrer quand même ?', { ok: 'Enregistrer' })) return send(true); fail(e); }
  };
  const rows = orders.map((o) => h('tr', null, h('td', null, dt(o.created_at)), h('td', null, h('strong', null, `${o.payload?.side ?? ''} ${o.payload?.qty ?? ''} ${o.symbol}`), h('span', { class: 'sub' }, `${o.payload?.type === 'limite' ? 'limite ' + m(o.payload.limitPrice) : 'marché'} · ${o.origin} · v${o.version}`)),
    h('td', null, status(o.status), o.status_reason ? h('span', { class: 'sub' }, o.status_reason) : null), h('td', { class: 'r num' }, `${n(o.filled_qty, 0)} / ${o.payload?.qty ?? '?'}`), h('td', { class: 'r num' }, m(o.avg_fill_price == null ? null : Number(o.avg_fill_price))), h('td', { class: 'r num' }, m(Number(o.fees)))));
  return [
    card('Saisir une opération faite chez votre courtier', 'Achat ou vente sans proposition, ou positions que vous détenez déjà (avec leur date et leur prix). La valeur doit être dans votre liste de suivi (onglet Analyse).',
      insts.length ? h('div', { class: 'vg-row' }, h('label', { class: 'vg-f' }, 'Valeur', sym), h('label', { class: 'vg-f' }, 'Sens', side), h('label', { class: 'vg-f' }, 'Quantité', qty), h('label', { class: 'vg-f' }, 'Prix unitaire (€)', price), h('label', { class: 'vg-f' }, 'Frais (€)', fees), h('label', { class: 'vg-f' }, 'Date', day),
        h('button', { class: 'btn primary', disabled: V.busy, onClick: () => send(false) }, 'Enregistrer')) : h('p', { class: 'vg-muted' }, 'Ajoutez d\'abord des valeurs dans l\'onglet Analyse.')),
    card('Historique des ordres', null,
      h('div', { class: 'vg-row' },
        h('button', { class: 'btn sm', onClick: () => download('vigie-ordres.csv', csv(orders, [['cree_le', (o) => o.created_at], ['statut', (o) => ORDER_STATUSES[o.status]], ['origine', (o) => o.origin], ['valeur', (o) => o.symbol], ['sens', (o) => o.payload?.side], ['quantite', (o) => o.payload?.qty], ['type', (o) => o.payload?.type], ['prix_limite', (o) => o.payload?.limitPrice], ['qte_executee', (o) => o.filled_qty], ['prix_moyen', (o) => o.avg_fill_price], ['frais', (o) => o.fees], ['raison', (o) => o.status_reason]])) }, icon('download', 14), ' Ordres (CSV)'),
        h('button', { class: 'btn sm', onClick: () => download('vigie-transactions.csv', csv([...V.d.fills.map((f) => ({ day: f.day, kind: 'execution', ...f, amount: (f.side === 'achat' ? -1 : 1) * f.qty * f.price - f.fees })), ...V.d.movements.map((x) => ({ day: x.day, kind: x.type, amount: x.type === 'depot' ? x.amount : -x.amount }))].sort((a, b) => (a.day < b.day ? -1 : 1)),
          [['date', (r) => r.day], ['type', (r) => r.kind], ['valeur', (r) => r.symbol], ['sens', (r) => r.side], ['quantite', (r) => r.qty], ['prix', (r) => r.price], ['frais', (r) => r.fees], ['montant_net', (r) => Math.round(r.amount * 100) / 100]])) }, icon('download', 14), ' Transactions (CSV)')),
      orders.length ? h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ...['Créé', 'Ordre', 'Statut', 'Exécuté', 'Prix moyen', 'Frais'].map((t, k) => h('th', { class: k > 2 ? 'r' : '' }, t)))), h('tbody', null, rows))) : empty('Aucun ordre', 'Les propositions, acceptations et saisies apparaîtront ici.')),
    card('Journal', 'Qui a fait quoi et quand', h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' }, h('tbody', null, (V.rows.audit || []).slice(0, 40).map((a) => h('tr', null, h('td', null, dt(a.at)), h('td', null, a.actor), h('td', null, a.action), h('td', { class: 'vg-muted' }, a.details?.payload ? `${a.details.payload.side} ${a.details.payload.qty} ${a.details.payload.symbol}` : a.details?.raison ?? ''))))))),
  ];
}

// ---------- Analyse ----------
const TM = { mode: 'scenarios', out: null };
function analyse() {
  const mk = V.d.market; const ctx = { ...V.d.ctx, now: Date.now() };
  const insts = mk.instruments();
  if (!V.symbol || !mk.instrument(V.symbol)) V.symbol = insts.find((i) => mk.quote(i.symbol).price)?.symbol ?? insts[0]?.symbol ?? null;
  const out = [watchlistCard()];
  if (!V.symbol || !mk.quote(V.symbol).price) { out.push(card('Pas encore de cours', null, h('p', { class: 'vg-muted' }, 'Cliquez « Mettre à jour les cours » (après 18 h, la séance du jour est incluse).'))); return out; }
  const sel = h('select', { class: 'vg-in', onChange: (e) => { V.symbol = e.target.value; TM.out = null; emit(); } }, insts.map((i) => h('option', { value: i.symbol, selected: i.symbol === V.symbol }, `${i.symbol} — ${i.name}`)));
  const c = runChart(ctx, V.symbol), r = runRegime(ctx, V.symbol), t = runTiming(ctx, V.symbol, { held: V.d.portfolio.positions.some((x) => x.symbol === V.symbol) }), d = runDecision(ctx, V.symbol);
  const q = mk.quote(V.symbol);
  const chartBox = h('div', { class: 'vg-chartbox' });
  const cr = c.resultat;
  if (cr) later(() => lineChart(chartBox, { x: cr.serie.map((b) => b.day), xfmt: ds, fmt: (v) => n(v), series: [{ name: 'Clôture', color: VG_COLORS.ink, values: cr.serie.map((b) => b.c) }, { name: 'MM20', color: VG_COLORS.s1, values: cr.mm.mm20 }, { name: 'MM50', color: VG_COLORS.s2, values: cr.mm.mm50 }, { name: 'MM200', color: VG_COLORS.s3, dash: true, values: cr.mm.mm200 }] }));
  const rr = r.resultat, tt = t.resultat, dd = d.resultat;
  out.push(
    h('div', { class: 'vg-row vg-pick' }, sel, h('span', { class: 'vg-muted' }, `${m(q.price)} · ${q.label}`)),
    card(`${mk.instrument(V.symbol).name} (${V.symbol})`, 'Clôtures ; l\'historique gratuit démarre à ~100 séances et s\'allonge chaque jour (MM200 indisponible au début)', cr ? chartBox : h('p', { class: 'vg-muted' }, c.raison)),
    h('div', { class: 'row2e vg-grid2' },
      card('Tendances et niveaux', null, cr ? h('table', { class: 'tbl vg-mono' }, h('tbody', null, cr.horizons.map((x) => h('tr', null, h('td', null, x.nom), h('td', null, x.tendance), h('td', { class: 'r num' }, n(x.mm)))),
        h('tr', null, h('td', null, 'RSI14 / ATR14'), h('td', { colspan: 2 }, `${n(cr.indicateurs.rsi14)} / ${n(cr.indicateurs.atr14)} (${n(cr.indicateurs.atr14Pct)} %)`)),
        h('tr', null, h('td', null, 'Supports'), h('td', { colspan: 2 }, cr.niveaux.supports.map((s) => n(s.prix)).join(' · ') || '—')), h('tr', null, h('td', null, 'Résistances'), h('td', { colspan: 2 }, cr.niveaux.resistances.map((s) => n(s.prix)).join(' · ') || '—')))) : null, foot(c)),
      card('Contexte et timing', null, h('p', null, h('span', { class: 'pill info' }, rr.regime), ' ', h('span', { class: 'vg-muted' }, rr.regle ?? rr.raison ?? '')),
        tt ? h('dl', { class: 'vg-kv' }, h('dt', null, 'Sens étudié'), h('dd', null, tt.sens ?? 'aucun'), tt.zone ? [h('dt', null, 'Zone'), h('dd', null, `${n(tt.zone.bas)} – ${n(tt.zone.haut)}`)] : null, h('dt', null, 'Déclencheur'), h('dd', null, tt.declencheur),
          h('dt', null, 'Atteint ?'), h('dd', null, h('span', { class: 'pill ' + (tt.declencheurAtteint ? 'good' : 'mute') }, tt.declencheurAtteint ? 'oui' : 'non')), tt.invalidation ? [h('dt', null, 'Invalidation'), h('dd', null, n(tt.invalidation))] : null) : h('p', { class: 'vg-muted' }, t.raison),
        h('details', { class: 'vg-details' }, h('summary', null, 'Règles explicites'), h('ul', { class: 'vg-ul' }, (rr.regles || []).map((x) => h('li', null, x)))), foot(t))),
    card('Synthèse de décision', null, h('p', null, h('span', { class: 'pill ' + (dd.conclusion === 'ne rien faire' ? 'mute' : 'good') }, dd.conclusion.toUpperCase())), h('p', { class: 'vg-muted' }, dd.synthese),
      h('div', { class: 'row2e vg-grid2' }, h('div', null, h('strong', null, 'Pour'), h('ul', { class: 'vg-ul' }, (dd.pour.length ? dd.pour : ['—']).map((x) => h('li', null, x)))), h('div', null, h('strong', null, 'Contre'), h('ul', { class: 'vg-ul' }, (dd.contre.length ? dd.contre : ['—']).map((x) => h('li', null, x))))),
      h('strong', null, 'Risques'), h('ul', { class: 'vg-ul' }, (dd.risques.length ? dd.risques : ['—']).map((x) => h('li', null, x))),
      h('strong', null, 'Ce qui ferait changer la conclusion'), h('ul', { class: 'vg-ul' }, dd.changerait.map((x) => h('li', null, x))),
      h('button', { class: 'btn primary', disabled: V.busy, onClick: () => run('proposer', { symbol: V.symbol }, 'Proposition créée : voir « À décider »').then((x) => { if (x) { V.tab = 'decider'; emit(); } }) }, 'Préparer une proposition à décider'),
      h('p', { class: 'vg-muted' }, 'Une proposition n\'est pas un ordre : rien n\'est transmis, vous restez seul à décider et à passer l\'ordre.'), foot(d)),
    timeMachine(ctx), skillsCard(ctx));
  return out;
}

function foot(r) {
  return h('details', { class: 'vg-details vg-muted' }, h('summary', null, `Statut : ${r.statut} · sources et limites`),
    h('div', null, `Sources : ${(r.sources || []).map((s) => s.nom).join(', ')} · données au ${r.donneesAu ?? 'n/d'}`), h('ul', { class: 'vg-ul' }, (r.limites || []).map((l) => h('li', null, l))));
}

function watchlistCard() {
  const mk = V.d.market;
  const list = mk.instruments().filter((i) => i.suivi);
  const kw = h('input', { placeholder: 'Nom ou symbole (ex. Danone, DSY.PAR)', class: 'vg-in vg-wide' });
  const results = h('div');
  const search = async () => {
    try {
      const r = await call('recherche', { q: kw.value });
      results.replaceChildren(...(r.resultats.length ? r.resultats.map((x) => h('div', { class: 'vg-row vg-res' }, h('span', null, `${x.symbol} — ${x.name} (${x.exchange}, ${x.currency}, ${x.type})`),
        x.horsPerimetre ? h('span', { class: 'pill bad' }, x.horsPerimetre) : h('button', { class: 'btn sm', onClick: () => run('suivi_ajout', x, `${x.symbol} ajoutée`) }, 'Ajouter'))) : [h('p', { class: 'vg-muted' }, 'Aucun résultat.')]));
    } catch (e) { fail(e); }
  };
  return card('Ma liste de suivi', 'Actions et ETF en euros, sans levier. Vigie n\'analyse que ces valeurs (et celles que vous détenez).',
    h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' }, h('tbody', null, list.map((i) => { const q = mk.quote(i.symbol); return h('tr', null, h('td', null, h('strong', null, i.symbol), ' ', i.name, i.benchmark ? h('span', { class: 'pill mute' }, ' référence') : null, i.last_error ? h('span', { class: 'sub vg-neg' }, i.last_error) : null),
      h('td', null, q.price ? `${m(q.price)} · ${q.label}` : q.label), h('td', { class: 'r num' }, `${mk.history(i.symbol).length} séances`),
      h('td', { class: 'r' }, i.benchmark ? null : h('button', { class: 'btn ghost sm', onClick: () => run('suivi_retrait', { symbol: i.symbol }, `${i.symbol} retirée`) }, 'Retirer'))); })))),
    h('div', { class: 'vg-row' }, kw, h('button', { class: 'btn', onClick: search }, 'Rechercher (1 requête)')), results);
}

function timeMachine(ctx) {
  const modes = segmented([{ value: 'scenarios', label: 'Scénarios' }, { value: 'replay', label: 'Rejeu historique' }, { value: 'backtest', label: 'Backtest' }], TM.mode, (v) => { TM.mode = v; TM.out = null; emit(); }, 'sm');
  const day = h('input', { type: 'date', class: 'vg-in', value: V.d.market.history(V.symbol).at(-30)?.day ?? '' });
  const go = () => {
    if (TM.mode === 'scenarios') TM.out = runScenarios(ctx, { symbol: V.symbol, horizon: 60, paths: 1500 });
    else if (TM.mode === 'replay') TM.out = runReplay(ctx, { symbol: V.symbol, day: day.value });
    else TM.out = runBacktest(ctx, { symbol: V.symbol, strategy: 'trend' });
    emit();
  };
  const r = TM.out;
  let res = null;
  if (r?.statut === 'indisponible') res = h('p', { class: 'infobox vg-warnbox' }, r.raison);
  else if (r && TM.mode === 'scenarios') res = [h('p', { class: 'infobox vg-warnbox' }, 'Simulations par rééchantillonnage du passé — ce ne sont PAS des probabilités fiables de gain futur.'),
    h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ...['Scénario', 'P5', 'Médiane', 'P95', '< −10 %'].map((x, k) => h('th', { class: k ? 'r' : '' }, x)))), h('tbody', null, r.resultat.scenarios.map((s) => h('tr', null, h('td', null, s.nom), h('td', { class: 'r ' + cls(s.p5) }, pc(s.p5)), h('td', { class: 'r ' + cls(s.mediane) }, pc(s.mediane)), h('td', { class: 'r ' + cls(s.p95) }, pc(s.p95)), h('td', { class: 'r' }, `${n(s.partSousMoins10Pct)} %`))))), foot(r)];
  else if (r && TM.mode === 'replay') { const x = r.resultat, o = x.observable; res = [h('dl', { class: 'vg-kv' }, h('dt', null, 'Données utilisées jusqu\'au'), h('dd', null, x.donneesMaxUtilisees ?? '—'), h('dt', null, 'Contexte'), h('dd', null, o.contexte.regime), h('dt', null, 'Timing'), h('dd', null, o.timing ? `${o.timing.declencheur} — atteint : ${o.timing.declencheurAtteint ? 'oui' : 'non'}` : 'n/d')),
    x.ensuite ? h('p', { class: 'infobox' }, `Après coup (information non disponible à cette date) : ${pc(x.ensuite.variationPct)} sur ${x.ensuite.seances} séances.`) : null, foot(r)]; }
  else if (r) res = [h('p', null, `${r.resultat.strategie} — ${r.resultat.regle}`), h('p', { class: 'vg-muted' }, `Test ${r.resultat.test.du} → ${r.resultat.test.au} : net ${pc(r.resultat.test.rendementNetPct)}, perte max ${pc(r.resultat.test.perteMaxPct)}, ${r.resultat.test.transactions} transactions, frais ${m(r.resultat.test.fraisTotal)}`), foot(r)];
  return card('Time Machine', 'Rejeu sans information future, backtest (calibration/test séparés), scénarios de sensibilité',
    modes, h('div', { class: 'vg-row' }, TM.mode === 'replay' ? h('label', { class: 'vg-f' }, 'Date', day) : null, h('button', { class: 'btn', onClick: go }, 'Lancer')), res);
}

function skillsCard(ctx) {
  const s = V.symbol;
  const list = [['Scanner de marché', () => runScanner(ctx)], ['Analyse graphique', () => runChart(ctx, s)], ['Contexte de marché', () => runRegime(ctx, s)], ['Timing d\'entrée et de sortie', () => runTiming(ctx, s)],
    ['Synthèse de décision', () => runDecision(ctx, s)], ['Scénarios', () => runScenarios(ctx, { symbol: s, paths: 200 })], ['Backtest', () => runBacktest(ctx, { symbol: s, strategy: 'trend' })]].map(([nom, f]) => { try { const r = f(); return { nom, statut: r.statut, raison: r.raison }; } catch (e) { return { nom, statut: 'indisponible', raison: e.message }; } });
  list.push({ nom: 'Veille d\'actualités', statut: 'indisponible', raison: 'Aucune source gratuite vérifiée branchée' }, { nom: 'Calendrier des événements', statut: 'indisponible', raison: 'Aucun calendrier gratuit vérifié branché' },
    { nom: 'Dimensionnement', statut: 'fonctionnel' }, { nom: 'Risque du portefeuille', statut: 'fonctionnel' }, { nom: 'Rejeu historique', statut: 'fonctionnel' });
  return h('details', { class: 'card vg-card vg-details' }, h('summary', null, 'État des 12 modules d\'analyse'),
    h('table', { class: 'tbl' }, h('tbody', null, list.map((x) => h('tr', null, h('td', null, x.nom), h('td', null, h('span', { class: 'pill ' + (x.statut === 'fonctionnel' ? 'good' : x.statut === 'indisponible' ? 'bad' : 'warn') }, x.statut)), h('td', { class: 'vg-muted' }, x.raison ?? ''))))));
}

// ---------- Réglages ----------
const LBL = { maxPositionPct: 'Poids max par ligne (%)', maxInvestedPct: 'Exposition max (%)', minCashReserve: 'Réserve de liquidités (€)', maxOrderValue: 'Montant max par ordre (€)', riskPerTradePct: 'Risque par proposition (% du portefeuille)', maxOrdersPerDay: 'Acceptations max par jour', maxCloseAgeDays: 'Retard max des cours (séances)', maxPriceDriftPct: 'Variation max avant revalidation (%)', proposalTtlMin: 'Validité minimale d\'une proposition (min)' };
function reglages() {
  const L = V.d.limits, F = getFeeModel(), paused = !!V.rows.settings?.paused;
  const inp = Object.fromEntries(Object.keys(LBL).map((k) => [k, h('input', { type: 'number', step: 'any', value: L[k] ?? DEFAULT_LIMITS[k], class: 'vg-in' })]));
  const fx = { fixed: h('input', { type: 'number', step: '0.01', value: F.fixed, class: 'vg-in' }), pct: h('input', { type: 'number', step: '0.001', value: F.pct, class: 'vg-in' }), min: h('input', { type: 'number', step: '0.01', value: F.min, class: 'vg-in' }) };
  return [
    card('Limites de risque', 'Seul vous pouvez les modifier ; elles s\'appliquent côté serveur à chaque acceptation',
      h('div', { class: 'vg-form' }, Object.keys(LBL).map((k) => h('label', { class: 'vg-f' }, LBL[k], inp[k]))),
      h('button', { class: 'btn primary', disabled: V.busy, onClick: () => run('reglages', { limits: Object.fromEntries(Object.entries(inp).map(([k, i]) => [k, i.value])) }, 'Limites enregistrées') }, 'Enregistrer')),
    card('Frais de votre courtier', `Pour les estimations uniquement (actuellement ${feeLabel()}) ; les frais réels sont ceux que vous saisissez`,
      h('div', { class: 'vg-form' }, h('label', { class: 'vg-f' }, 'Fixe par ordre (€)', fx.fixed), h('label', { class: 'vg-f' }, 'Proportionnel (%)', fx.pct), h('label', { class: 'vg-f' }, 'Minimum (€)', fx.min)),
      h('button', { class: 'btn primary', disabled: V.busy, onClick: () => run('reglages', { fees: { fixed: fx.fixed.value, pct: fx.pct.value, min: fx.min.value } }, 'Frais enregistrés') }, 'Enregistrer')),
    card('Pause', 'Bloque l\'acceptation de nouvelles propositions (les ordres déjà passés chez votre courtier ne sont pas concernés)',
      h('button', { class: 'btn ' + (paused ? 'primary' : 'danger'), disabled: V.busy, onClick: () => run('reglages', { paused: !paused }, paused ? 'Acceptations réactivées' : 'Acceptations suspendues') }, paused ? 'Réactiver les acceptations' : 'Suspendre les acceptations')),
    card('À savoir', null, h('ul', { class: 'vg-ul' },
      h('li', null, 'Vigie est indépendante du reste de Finance : ses versements, positions et opérations ne figurent ni dans vos opérations, ni dans le patrimoine, ni dans la page Bourse.'),
      h('li', null, 'Cours : clôtures Alpha Vantage (gratuit, 25 requêtes par jour), mises à jour chaque soir de semaine vers 18 h 25 (19 h 25 en été).'),
      h('li', null, 'Valeurs en euros uniquement pour l\'instant ; pas d\'actualités ni de calendrier des résultats.'),
      h('li', null, 'Aucun rendement n\'est promis : les règles sont simples, transparentes et non optimisées.'))),
  ];
}
