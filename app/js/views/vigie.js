// Vigie — brique INDÉPENDANTE de Finance : opportunités de marché en direct (US + Europe), achat ET vente.
// Vigie balaie automatiquement tout le marché ; vous VALIDEZ une opportunité (avec la quantité réellement achetée/vendue)
// ou vous la REJETEZ. Aucun courtier, aucun ordre transmis, aucune donnée Finance lue ni modifiée.
import { h, icon, money } from '../util.js';
import { emit } from '../state.js';
import { toast, confirmBox, segmented, empty } from '../ui.js';
import { kpi } from './common.js';
import { V, load, act, performance, pending, refreshLive, loadSeries, quoteOf, fxOf, prefsOf, INDEX_SYMS } from '../vigie/store.js';
import { lineChart, allocationBars, VG_COLORS } from '../vigie/chart.js';
import { ORDER_STATUSES, DEFAULT_LIMITS } from '../vigie/config.js';
import { feeLabel, getFeeModel, simFee } from '../vigie/fees.js';
import { portfolioRisk } from '../vigie/skills/portfolio-risk.js';
import { DETECTORS } from '../vigie/skills/opportunities.js';
import { sma } from '../vigie/skills/indicators.js';

export function meta() { return { title: 'Vigie', sub: 'Opportunités de marché en direct — vous validez ou rejetez', period: false, immoToggle: false }; }
export function badge() { return pending(); }

// ---------- formats ----------
const CUR = { EUR: '€', USD: '$', GBP: '£', CHF: 'CHF' };
const mc = (v, c = 'EUR') => (v == null || Number.isNaN(v) ? 'indisponible' : `${Number(v).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: v >= 1000 ? 2 : v >= 1 ? 2 : 4 })} ${CUR[c] ?? c}`);
const m = (v) => (v == null || Number.isNaN(v) ? 'indisponible' : money(v, 'EUR', 2));
const n = (v, d = 2) => (v == null ? 'indisponible' : Number(v).toLocaleString('fr-FR', { maximumFractionDigits: d }));
const pc = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Number(v).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} %`);
const cls = (v) => (v == null ? '' : v > 0 ? 'vg-pos' : v < 0 ? 'vg-neg' : '');
const dt = (t) => (t ? new Date(t).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const tm = (t) => (t ? new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—');
const ds = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '');
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const ago = (t) => { const s = Math.round((Date.now() - Date.parse(t)) / 1000); return s < 90 ? `il y a ${s} s` : s < 5400 ? `il y a ${Math.round(s / 60)} min` : dt(t); };
const card = (title, sub, ...kids) => h('section', { class: 'card vg-card' }, h('header', null, h('h2', null, title), sub ? h('div', { class: 'sub' }, sub) : null), ...kids);
const fail = (e) => toast(e.message || String(e), 'error');
const later = (f) => requestAnimationFrame(() => requestAnimationFrame(f));
const STATUS_KIND = { propose: 'info', execute: 'good', refuse: 'mute', expire: 'mute', annule: 'mute', approuve: 'warn', partiel: 'warn' };
const STATUS_TXT = { ...ORDER_STATUSES, propose: 'À décider', execute: 'Validée', refuse: 'Rejetée', expire: 'Expirée' };
const status = (s) => h('span', { class: 'pill ' + (STATUS_KIND[s] || 'mute') }, STATUS_TXT[s] || s);

async function run(action, body, okMsg) {
  try { const r = await act(action, body); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg); return r; } catch (e) { fail(e); return null; }
}

// ---------- cours en direct : mise à jour en place (sans redessiner) ----------
let timer = null, reloadTick = 0;
function startLive() {
  if (timer) return;
  const tick = async () => {
    if (!location.hash.startsWith('#/vigie') || document.hidden) return;
    if (!V.loaded) { setTimeout(tick, 500); return; }   // premiers cours dès que les positions et propositions sont connues
    const before = V.d ? V.d.open.map((o) => o.id).join() : '';
    if (++reloadTick % 6 === 0) await load();   // nouvelles opportunités : relecture toutes les 3 min
    if (await refreshLive()) paintLive();
    if (V.d && V.d.open.map((o) => o.id).join() !== before) emit();
  };
  tick(); timer = setInterval(tick, 30000);
}
function liveLine(sym) {
  const q = quoteOf(sym);
  return h('span', { class: 'vg-live', 'data-live': sym }, liveText(q));
}
function liveText(q) {
  if (!q?.price) return 'cours indisponible';
  return `${mc(q.price, q.currency)}  ${pc(q.changePct)}  ·  ${q.label || (q.realtime ? 'temps réel' : 'différé')}`;
}
function paintLive() {
  document.querySelectorAll('[data-live]').forEach((el) => { const q = quoteOf(el.dataset.live); el.textContent = liveText(q); el.classList.toggle('vg-pos', (q?.changePct ?? 0) > 0); el.classList.toggle('vg-neg', (q?.changePct ?? 0) < 0); });
  const st = document.querySelector('.vg-livestamp'); if (st) st.textContent = `cours actualisés à ${tm(V.liveAt)}`;
}

// ---------- rendu principal ----------
export function render() {
  if (!V.loaded && !V.loading && !V.error) load({ init: true });
  startLive();
  if (!V.loaded) return [intro(), V.error ? card('Vigie indisponible', null, h('p', { class: 'vg-neg' }, V.error), h('button', { class: 'btn', onClick: () => load({ init: true }) }, 'Réessayer')) : card('Chargement…', 'Lecture des opportunités')];
  if (!V.tab) V.tab = 'opps';
  const tabs = segmented([
    { value: 'opps', label: `Opportunités${pending() ? ` (${pending()})` : ''}` }, { value: 'positions', label: 'Positions' }, { value: 'synthese', label: 'Synthèse' },
    { value: 'historique', label: 'Historique' }, { value: 'marche', label: 'Marché et méthodes' }, { value: 'reglages', label: 'Réglages' },
  ], V.tab, (v) => { V.tab = v; emit(); }, 'vg-tabs');
  const body = { opps, positions, synthese, historique, marche, reglages }[V.tab]?.() ?? opps();
  return [intro(), tabs, ...[body].flat()];
}

function intro() {
  const sc = V.rows?.scans?.[0] ?? V.etat?.dernierBalayage;
  const rg = sc?.regime;
  const chip = (r, label) => (r ? h('span', { class: 'pill ' + (r.state === 'favorable' ? 'good' : r.state === 'défavorable' ? 'bad' : 'warn'), title: (r.reasons || []).join(' · ') }, `${label} : ${r.state}`) : null);
  return h('div', { class: 'vg-intro' },
    h('div', null, icon('target', 16), h('strong', null, ' Vigie analyse tout le marché (US + Europe) toutes les 5 minutes'), ' et vous propose des opportunités d\'achat et de vente argumentées. Vous validez avec la quantité réellement achetée ou vendue, ou vous rejetez. Aucun ordre n\'est transmis.'),
    h('div', { class: 'vg-row vg-introbar' },
      sc ? h('span', { class: 'vg-muted' }, `Dernier balayage ${ago(sc.at)} : ${sc.universe ?? 0} actions analysées, ${sc.opportunities ?? 0} opportunités`) : h('span', { class: 'vg-muted' }, 'Premier balayage en attente (marchés ouverts : toutes les 5 min)'),
      chip(rg?.us, 'Marché US'), chip(rg?.eu, 'Marché européen'),
      h('span', { class: 'vg-muted vg-livestamp' }, V.liveAt ? `cours actualisés à ${tm(V.liveAt)}` : 'cours en cours de chargement…')));
}

// ---------- Opportunités ----------
function opps() {
  const list = [...V.d.open].sort((a, b) => ((b.payload?.side === 'vente') - (a.payload?.side === 'vente')) || ((b.analysis?.score ?? 0) - (a.analysis?.score ?? 0)));
  if (!list.length) {
    const sc = V.rows.scans?.[0];
    return card('Aucune opportunité en attente', null,
      h('p', { class: 'vg-muted' }, 'Vigie ne propose que les situations qui réunissent des signaux solides (score minimum réglable). Marchés fermés, contexte défavorable ou absence de signal : « ne rien faire » est souvent la meilleure décision.'),
      sc?.errors?.length ? h('p', { class: 'vg-neg' }, `Dernier balayage : ${sc.errors.length} incident(s) — ${sc.errors[0].message}`) : null,
      h('button', { class: 'btn', disabled: V.busy, onClick: () => run('analyser', {}, (r) => (r.deja ? 'Balayage déjà effectué il y a moins de 2 minutes' : `Balayage terminé : ${r.universe} actions, ${r.opportunities} opportunités, ${r.proposals + r.exits} proposition(s)`)) }, 'Lancer un balayage maintenant'));
  }
  return list.map(oppCard);
}

function oppCard(o) {
  const p = o.payload; const a = o.analysis || {}; const R = o.reasons || {};
  if (!p) return null;
  const sell = p.side === 'vente';
  const q = quoteOf(p.symbol);
  const F = (V.form[o.id] ??= { qty: p.qty, price: q?.price ? Number(q.price.toFixed(4)) : p.limitPrice, fees: '' });
  const fx = fxOf(p.currency) ?? p.fx ?? 1;
  const list = (t, xs, c = '') => (xs?.length ? h('div', { class: c }, h('strong', null, t), h('ul', { class: 'vg-ul' }, xs.map((x) => h('li', null, x)))) : null);
  const L = a.niveaux || {};
  const qty = h('input', { type: 'number', min: 1, step: 1, value: F.qty, class: 'vg-in vg-sm', onInput: (e) => { F.qty = e.target.value; } });
  const price = h('input', { type: 'number', min: 0, step: '0.0001', value: F.price, class: 'vg-in vg-sm', onInput: (e) => { F.price = e.target.value; } });
  const fees = h('input', { type: 'number', min: 0, step: '0.01', value: F.fees, placeholder: n(simFee((Number(F.qty) || 0) * (Number(F.price) || 0) * fx)), class: 'vg-in vg-sm', onInput: (e) => { F.fees = e.target.value; } });
  const day = h('input', { type: 'date', value: today(), class: 'vg-in' });
  const chartBox = h('div', { class: 'vg-chartbox' });
  const det = h('details', { class: 'vg-details', open: !!V.open[o.id + 'c'], onToggle: async (e) => { V.open[o.id + 'c'] = e.target.open; if (e.target.open && !chartBox.firstChild) drawChart(chartBox, p.symbol, L); } }, h('summary', null, 'Graphique (2 ans, moyennes 50 et 200 jours)'), chartBox);
  if (V.open[o.id + 'c']) later(() => drawChart(chartBox, p.symbol, L));
  return h('section', { class: 'card vg-card vg-order' + (sell ? ' vg-sell' : '') },
    h('div', { class: 'vg-orderhead' },
      h('span', { class: 'vg-big' }, h('span', { class: 'vg-' + p.side }, sell ? (a.kind === 'alleger' ? 'ALLÉGER' : 'VENDRE') : 'ACHETER'), ` ${p.name}`),
      h('span', null, h('span', { class: 'pill info' }, `${p.symbol} · ${p.exchange || ''}`), ' ', a.score != null ? h('span', { class: 'pill ' + (a.score >= 80 ? 'good' : 'warn') }, `score ${a.score}/100${a.confiance ? ' · confiance ' + a.confiance : ''}`) : null)),
    h('div', { class: 'vg-liveline' }, liveLine(p.symbol), h('span', { class: 'vg-muted' }, ` · à la proposition : ${mc(p.refPrice, p.currency)} (${dt(o.created_at)})`)),
    h('p', { class: 'vg-synth' }, R.synthese || ''),
    a.signaux?.length ? h('div', { class: 'vg-signals' }, h('strong', null, 'Pourquoi'), a.signaux.map((s) => h('div', { class: 'vg-signal' },
      h('div', null, h('strong', null, s.nom), h('span', { class: 'vg-muted' }, ` — force ${Math.round(s.force * 100)} %`)), h('div', null, s.explication),
      h('div', { class: 'vg-muted' }, `Méthode : ${s.reference}`, s.historique?.n ? ` · Sur ce titre (2 ans) : ${s.historique.n} cas, ${s.historique.winPct} % gagnants, médiane ${pc(s.historique.medianPct)} à ${s.historique.horizon} séances (indicatif)` : '')))) : null,
    !sell && L.entree ? h('div', { class: 'infobox vg-info' }, h('strong', null, 'Plan'), h('dl', { class: 'vg-kv' },
      h('dt', null, 'Entrée'), h('dd', null, `${mc(L.entree, p.currency)} (limite conseillée ${mc(L.limite, p.currency)})`),
      h('dt', null, 'Stop (sortie)'), h('dd', null, `${mc(L.stop, p.currency)} (${pc(L.stopPct)}) — Vigie vous proposera de vendre s'il est touché`),
      h('dt', null, 'Objectifs'), h('dd', null, `${mc(L.objectif1, p.currency)} puis ${mc(L.objectif2, p.currency)} (2 et 3 fois le risque)`),
      h('dt', null, 'Horizon'), h('dd', null, `≈ ${a.horizon ?? '?'} séances`),
      a.taille ? [h('dt', null, 'Taille suggérée'), h('dd', null, `${a.taille.qty} titre(s) ≈ ${m(a.taille.amount)} — perte ≈ ${m(a.taille.risk)} si le stop est touché`)] : null)) : null,
    sell && L.cours ? h('div', { class: 'infobox vg-info' }, h('strong', null, 'Position'), h('dl', { class: 'vg-kv' },
      h('dt', null, 'Prix de revient'), h('dd', null, mc(L.prixRevient, p.currency)), h('dt', null, 'Résultat latent'), h('dd', { class: cls(L.gainPct) }, pc(L.gainPct)),
      h('dt', null, 'Stop suiveur'), h('dd', null, mc(L.stopSuiveur, p.currency)), h('dt', null, 'Quantité proposée'), h('dd', null, `${p.qty} titre(s)`))) : null,
    a.faits ? h('div', { class: 'vg-facts vg-muted' }, [a.faits.analystes ? `Analystes : ${a.faits.analystes.libelle} (${a.faits.analystes.note}/5)` : null, a.faits.perCourant ? `PER ${n(a.faits.perCourant, 1)}${a.faits.perEstime ? ' → ' + n(a.faits.perEstime, 1) : ''}` : null,
      a.faits.var52Pct != null ? `${pc(a.faits.var52Pct)} sur 1 an` : null, a.faits.prochainsResultats ? `résultats le ${new Date(a.faits.prochainsResultats).toLocaleDateString('fr-FR')}` : null, a.faits.capitalisation ? `capitalisation ${n(a.faits.capitalisation / 1e9, 1)} Md ${p.currency}` : null].filter(Boolean).join(' · ')) : null,
    h('div', { class: 'row2e vg-grid2' }, list('Pour', R.pour), list('Contre', R.contre)), list('Risques', R.risques), list('Ce qui ferait changer la conclusion', R.changerait),
    a.actualites?.length ? h('div', null, h('strong', null, 'Actualités récentes (faits rapportés, non vérifiés par Vigie)'), h('ul', { class: 'vg-ul' }, a.actualites.map((x) => h('li', null, x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer' }, x.titre) : x.titre, h('span', { class: 'vg-muted' }, ` — ${x.source}${x.publieLe ? ', ' + dt(x.publieLe) : ''}`))))) : null,
    det,
    h('div', { class: 'vg-validate' },
      h('div', { class: 'vg-row' }, h('label', { class: 'vg-f' }, sell ? 'Quantité vendue' : 'Quantité achetée', qty), h('label', { class: 'vg-f' }, `Prix unitaire (${CUR[p.currency] ?? p.currency})`, price), h('label', { class: 'vg-f' }, 'Frais (€)', fees), h('label', { class: 'vg-f' }, 'Date', day)),
      h('div', { class: 'vg-actions' },
        h('button', { class: 'btn primary lg', disabled: V.busy, onClick: async () => {
          const qn = Number(qty.value), pn = Number(price.value);
          if (!(qn > 0) || !(pn > 0)) return toast('Indiquez la quantité et le prix', 'error');
          const ok = await confirmBox(`${sell ? 'Vente' : 'Achat'} de ${qn} ${p.symbol} à ${mc(pn, p.currency)} (≈ ${m(qn * pn * fx)}).\n\nConfirmez-vous l'avoir passé chez votre courtier ? Vigie l'ajoute à votre portefeuille.`, { ok: sell ? 'Valider la vente' : 'Valider l\'achat', title: 'Valider l\'opportunité' });
          if (!ok) return;
          const r = await run('valider', { id: o.id, qty: qn, price: pn, fees: fees.value === '' ? simFee(qn * pn * fx) : Number(fees.value), day: day.value }, (x) => (x.warnings?.length ? x.warnings.join(' ') : `${sell ? 'Vente' : 'Achat'} validé : portefeuille mis à jour`));
          if (r) delete V.form[o.id];
        } }, sell ? 'Valider la vente' : 'Valider l\'achat'),
        h('button', { class: 'btn danger lg', disabled: V.busy, onClick: () => run('rejeter', { id: o.id }, 'Opportunité rejetée') }, 'Rejeter'))));
}

async function drawChart(box, sym, L = {}) {
  box.replaceChildren(h('p', { class: 'vg-muted' }, 'Chargement du graphique…'));
  try {
    const bars = (await loadSeries(sym)).slice(-504);
    if (!bars.length) { box.replaceChildren(h('p', { class: 'vg-muted' }, 'Historique indisponible')); return; }
    const c = bars.map((b) => b.c), m50 = sma(c, 50), m200 = sma(c, 200);
    box.replaceChildren();
    lineChart(box, { x: bars.map((b) => b.day), xfmt: ds, fmt: (v) => n(v), series: [{ name: 'Clôture', color: VG_COLORS.ink, values: c }, { name: 'MM50', color: VG_COLORS.s1, values: m50 }, { name: 'MM200', color: VG_COLORS.s2, values: m200, dash: true }, ...(L.stop ? [{ name: 'Stop', color: '#d03b3b', dash: true, values: c.map((_, i) => (i > c.length - 60 ? L.stop : null)) }] : [])] });
  } catch (e) { box.replaceChildren(h('p', { class: 'vg-neg' }, e.message)); }
}

// ---------- Positions ----------
function positions() {
  const pf = V.d.portfolio; const P = V.d.pos;
  const held = Object.values(P).filter((p) => p.qty > 0);
  const risk = portfolioRisk(pf, V.d.limits);
  const bars = h('div');
  if (risk.disponible && held.length) later(() => allocationBars(bars, [...risk.poids.map((w) => ({ label: w.symbol, pct: w.pct })), { label: 'Liquidités', pct: risk.liquiditesPct, cash: true }], { limitPct: V.d.limits.maxPositionPct }));
  const rows = held.map((p) => {
    const q = quoteOf(p.symbol); const e = pf.positions.find((x) => x.symbol === p.symbol);
    const g = q?.price && p.avgCostCcy ? (q.price / p.avgCostCcy - 1) * 100 : null;
    return h('tr', null, h('td', null, h('strong', null, p.symbol), h('span', { class: 'sub' }, q?.name ?? V.rows.instruments.find((i) => i.symbol === p.symbol)?.name ?? '')),
      h('td', { class: 'r num' }, n(p.qty, 0)), h('td', { class: 'r num' }, mc(p.avgCostCcy, p.currency)), h('td', { class: 'r' }, liveLine(p.symbol)),
      h('td', { class: 'r num' }, m(e?.value)), h('td', { class: 'r num ' + cls(e?.unrealized) }, m(e?.unrealized), h('span', { class: 'sub ' + cls(g) }, pc(g) + ' en devise')), h('td', { class: 'r' }, pc(e?.weightPct).replace('+', '')));
  });
  return [
    card('Mes positions', `Valorisation en euros au cours du moment (taux de change du jour) · liquidités ${m(pf.cash)} · Vigie réévalue chaque position toutes les 5 minutes et vous propose de vendre ou d'alléger si nécessaire`,
      held.length ? h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ...['Valeur', 'Qté', 'PRU (devise)', 'Cours', 'Valeur €', 'Latent €', 'Poids'].map((t, k) => h('th', { class: k ? 'r' : '' }, t)))), h('tbody', null, rows)))
        : empty('Aucune position', 'Validez une opportunité, ou saisissez ci-dessous les titres que vous détenez déjà.')),
    h('div', { class: 'row2e vg-grid2' },
      card('Répartition', `Trait rouge : limite par ligne (${V.d.limits.maxPositionPct} %)`, bars),
      card('Risque', null, risk.disponible ? h('dl', { class: 'vg-kv' }, h('dt', null, 'Exposition investie'), h('dd', null, `${n(risk.investiPct)} %`), h('dt', null, 'Plus grosse ligne'), h('dd', null, risk.plusGrosseLigne ? `${risk.plusGrosseLigne.symbol} ${n(risk.plusGrosseLigne.pct)} %` : '—'), h('dt', null, 'Concentration (HHI)'), h('dd', null, `${n(risk.hhi, 0)} / 10 000`)) : h('p', { class: 'vg-muted' }, risk.raison),
        risk.depassements?.length ? h('div', { class: 'infobox vg-warnbox' }, risk.depassements.join(' ; ')) : null)),
    tradeForm(),
  ];
}

function tradeForm() {
  const f = V.form.__trade ??= { symbol: '', side: 'achat', qty: '', price: '', fees: '', day: today() };
  const inp = (k, attrs) => h('input', { ...attrs, value: f[k], class: 'vg-in ' + (attrs.class || ''), onInput: (e) => { f[k] = e.target.value; } });
  const side = h('select', { class: 'vg-in', onChange: (e) => { f.side = e.target.value; } }, h('option', { value: 'achat', selected: f.side === 'achat' }, 'Achat'), h('option', { value: 'vente', selected: f.side === 'vente' }, 'Vente'));
  const send = async (confirm = false) => {
    try { const r = await act('saisie', { symbol: f.symbol, side: f.side, qty: Number(f.qty), price: Number(f.price), fees: Number(f.fees || 0), day: f.day, confirm }); toast(`Enregistré : ${r.name} (${r.currency})`); delete V.form.__trade; }
    catch (e) { if (e.code === 'CHECK' && await confirmBox(e.message + '\n\nEnregistrer quand même ?', { ok: 'Enregistrer' })) return send(true); fail(e); }
  };
  return card('Saisir un titre déjà détenu ou une opération faite sans Vigie', 'Symbole Yahoo : AAPL, NVDA, MSFT (US) · MC.PA, AIR.PA (Paris) · SAP.DE (Francfort) · ULVR.L (Londres). Le prix est dans la devise du titre.',
    h('div', { class: 'vg-row' }, h('label', { class: 'vg-f' }, 'Symbole', inp('symbol', { placeholder: 'ex. NVDA', class: 'vg-sm' })), h('label', { class: 'vg-f' }, 'Sens', side), h('label', { class: 'vg-f' }, 'Quantité', inp('qty', { type: 'number', min: 1, step: 1, class: 'vg-sm' })),
      h('label', { class: 'vg-f' }, 'Prix unitaire', inp('price', { type: 'number', min: 0, step: '0.0001', class: 'vg-sm' })), h('label', { class: 'vg-f' }, 'Frais (€)', inp('fees', { type: 'number', min: 0, step: '0.01', class: 'vg-sm' })), h('label', { class: 'vg-f' }, 'Date', inp('day', { type: 'date' })),
      h('button', { class: 'btn primary', disabled: V.busy, onClick: () => send(false) }, 'Enregistrer')));
}

// ---------- Synthèse ----------

function synthese() {
  const pf = V.d.portfolio;
  const chartBox = h('div', { class: 'vg-chartbox' }); const perBox = h('div');
  performance().then((perf) => {

    if (perf.series.length > 1) lineChart(chartBox, { x: perf.series.map((s) => s.day), xfmt: ds, fmt: (v) => money(v, 'EUR', 0), series: [{ name: 'Valeur du portefeuille', color: VG_COLORS.s1, values: perf.series.map((s) => s.value) }, { name: 'Apports nets cumulés', color: VG_COLORS.s2, dash: true, values: perf.series.map((s) => s.netContributions) }] });
    else chartBox.replaceChildren(empty('Pas encore d\'historique', 'Déclarez vos versements et validez des opportunités.'));
    perBox.replaceChildren(h('table', { class: 'tbl' }, h('thead', null, h('tr', null, h('th', null, 'Période'), h('th', { class: 'r' }, 'Rendement (TWR)'), h('th', { class: 'r' }, 'Gain hors apports'))),
      h('tbody', null, perf.periods.map((p) => h('tr', null, h('td', null, p.periode), h('td', { class: 'r num ' + cls(p.twrPct) }, pc(p.twrPct)), h('td', { class: 'r num ' + cls(p.gain) }, m(p.gain)))))));
  }).catch((e) => chartBox.replaceChildren(h('p', { class: 'vg-neg' }, e.message)));
  const amount = h('input', { type: 'number', min: '0.01', step: '0.01', placeholder: 'Montant (€)', class: 'vg-in' });
  const day = h('input', { type: 'date', value: today(), class: 'vg-in' });
  const go = (type) => () => run('versement', { type, amount: Number(amount.value), day: day.value }, type === 'depot' ? 'Versement enregistré' : 'Retrait enregistré');
  return [
    h('div', { class: 'kpis vg-kpis' },
      kpi({ title: 'Valeur du portefeuille', value: m(pf.value), sub: 'EUR · au cours du moment · frais déduits', ic: 'wallet' }),
      kpi({ title: 'Apports nets', value: m(pf.netContributions), sub: `Versé ${m(pf.deposits)} − retiré ${m(pf.withdrawals)} : ce n'est pas un gain` }),
      kpi({ title: 'Gain hors apports', value: h('span', { class: cls(pf.gain) }, m(pf.gain)), sub: `Réalisé ${m(pf.realized)} · latent ${m(pf.unrealized)}` }),
      kpi({ title: 'Liquidités', value: m(pf.cash), sub: `Frais cumulés ${m(pf.fees)}${!V.d.movements.length ? ' · déclarez vos versements' : ''}` })),
    card('Valeur et apports', 'Clôtures quotidiennes converties au taux de change du jour (approximation pour les titres en devises)', chartBox),
    card('Performance par période', 'Rendement pondéré par le temps (TWR), net de frais, hors effet des versements et retraits', perBox),
    card('Déclarer un versement ou un retrait', 'Vigie ne déplace jamais d\'argent : indiquez ce que vous avez versé sur votre compte courtier (ou retiré)',
      h('div', { class: 'vg-row' }, amount, day, h('button', { class: 'btn', disabled: V.busy, onClick: go('depot') }, 'J\'ai versé'), h('button', { class: 'btn', disabled: V.busy, onClick: go('retrait') }, 'J\'ai retiré'))),
  ];
}

// ---------- Historique ----------
function csv(rows, cols) {
  const cell = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : s; };
  return '﻿' + [cols.map((c) => c[0]).join(';'), ...rows.map((r) => cols.map((c) => cell(c[1](r))).join(';'))].join('\n');
}
function download(name, text) { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: name }); document.body.append(a); a.click(); a.remove(); }
function historique() {
  const orders = V.d.orders.filter((o) => o.status !== 'propose');
  const rows = orders.map((o) => h('tr', null, h('td', null, dt(o.updated_at)), h('td', null, h('strong', null, `${o.payload?.side === 'vente' ? 'Vente' : 'Achat'} ${o.symbol}`), h('span', { class: 'sub' }, `${o.payload?.name ?? ''} · ${o.origin === 'saisie' ? 'saisie directe' : 'opportunité'}${o.analysis?.score ? ' · score ' + o.analysis.score : ''}`)),
    h('td', null, status(o.status), o.status_reason ? h('span', { class: 'sub' }, o.status_reason) : null), h('td', { class: 'r num' }, o.status === 'execute' ? n(o.filled_qty, 0) : '—'), h('td', { class: 'r num' }, o.avg_fill_price ? mc(Number(o.avg_fill_price), o.payload?.currency) : '—')));
  return [
    card('Décisions', 'Opportunités validées, rejetées ou expirées (une opportunité expire quand ses conditions ne sont plus réunies)',
      h('div', { class: 'vg-row' },
        h('button', { class: 'btn sm', onClick: () => download('vigie-decisions.csv', csv(orders, [['date', (o) => o.updated_at], ['statut', (o) => STATUS_TXT[o.status]], ['valeur', (o) => o.symbol], ['nom', (o) => o.payload?.name], ['sens', (o) => o.payload?.side], ['quantite', (o) => o.filled_qty], ['prix', (o) => o.avg_fill_price], ['devise', (o) => o.payload?.currency], ['frais_eur', (o) => o.fees], ['score', (o) => o.analysis?.score], ['raison', (o) => o.status_reason]])) }, icon('download', 14), ' Décisions (CSV)'),
        h('button', { class: 'btn sm', onClick: () => download('vigie-transactions.csv', csv(V.rows.fills, [['date', (f) => f.day], ['valeur', (f) => f.symbol], ['sens', (f) => f.side], ['quantite', (f) => f.qty], ['prix', (f) => f.price], ['devise', (f) => f.currency], ['taux_eur', (f) => f.fx], ['frais_eur', (f) => f.fees]])) }, icon('download', 14), ' Transactions (CSV)')),
      orders.length ? h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ...['Date', 'Opération', 'Statut', 'Qté', 'Prix'].map((t, k) => h('th', { class: k > 2 ? 'r' : '' }, t)))), h('tbody', null, rows))) : empty('Aucune décision', 'Vos validations et rejets apparaîtront ici.')),
    card('Journal', 'Qui a fait quoi et quand', h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' }, h('tbody', null, (V.rows.audit || []).slice(0, 50).map((x) => h('tr', null, h('td', null, dt(x.at)), h('td', null, x.actor), h('td', null, x.action), h('td', { class: 'vg-muted' }, x.details?.raison ?? (x.details?.qty ? `${x.details.qty} @ ${x.details.prix}` : x.details?.score ? `score ${x.details.score}` : '')))))))),
  ];
}

// ---------- Marché et méthodes ----------
function marche() {
  const sc = V.rows.scans?.[0]; const rg = sc?.regime;
  const reg = (r, t) => (r ? h('div', null, h('strong', null, `${t} : `), h('span', { class: 'pill ' + (r.state === 'favorable' ? 'good' : r.state === 'défavorable' ? 'bad' : 'warn') }, r.state), h('div', { class: 'vg-muted' }, (r.reasons || []).join(' · '), ` · exposition conseillée ${Math.round((r.exposure ?? 1) * 100)} %`)) : null);
  return [
    card('Contexte de marché', 'Filtre de tendance des indices et régime de volatilité (Faber 2007) : en marché défavorable, Vigie réduit les tailles et ne garde que les meilleurs signaux',
      h('div', { class: 'vg-row vg-idx' }, INDEX_SYMS.map((s) => h('span', { class: 'vg-idxitem' }, h('strong', null, { '^GSPC': 'S&P 500', '^NDX': 'Nasdaq 100', '^STOXX50E': 'Euro Stoxx 50', '^VIX': 'VIX' }[s]), ' ', liveLine(s)))),
      reg(rg?.us, 'États-Unis'), reg(rg?.eu, 'Europe')),
    card('Meilleures opportunités du marché', 'Classement global du dernier balayage (avant prise en compte de vos réglages et de votre portefeuille)',
      V.rows.opps.length ? h('table', { class: 'tbl' }, h('tbody', null, V.rows.opps.slice(0, 20).map((o) => h('tr', null, h('td', null, h('strong', null, o.symbol), h('span', { class: 'sub' }, o.quote?.name ?? '')), h('td', null, (o.analysis?.signaux || []).map((s) => s.nom).join(' · ')), h('td', { class: 'r' }, h('span', { class: 'pill info' }, `${o.score}/100`)))))) : empty('Aucune opportunité active', 'Marchés fermés ou aucun signal suffisant.')),
    card('Balayages récents', 'Toutes les 5 minutes en semaine, quand la Bourse européenne ou Wall Street est ouverte',
      h('div', { class: 'vg-scroll' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ...['Heure', 'Actions', 'Candidats', 'Opportunités', 'Propositions', 'Durée', 'Incidents'].map((t, k) => h('th', { class: k ? 'r' : '' }, t)))),
        h('tbody', null, (V.rows.scans || []).map((s) => h('tr', null, h('td', null, dt(s.at)), h('td', { class: 'r' }, s.universe), h('td', { class: 'r' }, s.candidates), h('td', { class: 'r' }, s.opportunities), h('td', { class: 'r' }, (s.proposals ?? 0) + (s.exits ?? 0)), h('td', { class: 'r' }, `${n((s.duration_ms ?? 0) / 1000, 1)} s`), h('td', { class: 'r ' + (s.errors?.length ? 'vg-neg' : '') }, s.errors?.length ?? 0))))))),
    card('Méthodes d\'analyse utilisées', 'Chaque opportunité cite la méthode, son explication et la statistique du signal sur le titre lui-même',
      h('ol', { class: 'vg-ul' }, Object.values(DETECTORS).map((d) => h('li', null, h('strong', null, d.nom), ` — horizon ≈ ${d.horizon} séances. `, h('span', { class: 'vg-muted' }, d.ref))),
        h('li', null, h('strong', null, 'Dérive après des résultats bien accueillis'), ' — horizon ≈ 40 séances. ', h('span', { class: 'vg-muted' }, 'Bernard & Thomas (1989)'))),
      h('p', null, h('strong', null, 'Gestion du risque. '), 'Stop à 2 à 2,5 fois la volatilité moyenne (ATR) sous le cours ; taille = 1 % du capital risqué jusqu\'au stop (réduite si le marché est défavorable), plafonnée par vos limites ; sortie « chandelier » (plus haut des 22 séances − 3 ATR) ; prise de bénéfices partielle à 2 fois le risque si surachat ; allègement avant des résultats quand le gain latent est important.'),
      h('p', null, h('strong', null, 'Contre-pouvoirs. '), 'Malus si l\'entrée est tardive (cours > 25 % au-dessus de la MM50), si des résultats tombent dans les 4 jours, si le consensus des analystes est négatif, si le signal a mal fonctionné sur ce titre ; score minimum réglable.'),
      h('p', { class: 'vg-muted' }, 'Sources : cotations et historiques Yahoo Finance (API publique non officielle, sans clé ; actions US en « Nasdaq Real Time Price », autres places souvent différées de 15 min — chaque cours affiche son statut). Ces méthodes décrivent des tendances statistiques passées : aucune ne garantit un gain futur.')),
  ];
}

// ---------- Réglages ----------
const LBL = { maxPositionPct: 'Poids max par ligne (%)', riskPerTradePct: 'Risque par opportunité (% du capital)', maxOrderValue: 'Montant max par achat (€)', minCashReserve: 'Réserve de liquidités (€)', maxInvestedPct: 'Exposition max (%)' };
const REG = { us: 'États-Unis', fr: 'France', de: 'Allemagne', nl: 'Pays-Bas', gb: 'Royaume-Uni', ch: 'Suisse', it: 'Italie', es: 'Espagne', be: 'Belgique', se: 'Suède', dk: 'Danemark', fi: 'Finlande' };
function reglages() {
  const L = V.d.limits, P = prefsOf(V.rows.settings), F = getFeeModel(), paused = !!V.rows.settings?.paused;
  const pin = { minScore: h('input', { type: 'number', min: 40, max: 95, value: P.minScore, class: 'vg-in' }), capitalRef: h('input', { type: 'number', min: 100, step: 100, value: P.capitalRef, class: 'vg-in' }), maxOpen: h('input', { type: 'number', min: 1, max: 30, value: P.maxOpen, class: 'vg-in' }) };
  const regs = Object.fromEntries(Object.keys(REG).map((r) => [r, h('input', { type: 'checkbox', checked: P.regions.includes(r) })]));
  const lin = Object.fromEntries(Object.keys(LBL).map((k) => [k, h('input', { type: 'number', step: 'any', value: L[k] ?? DEFAULT_LIMITS[k], class: 'vg-in' })]));
  const fx = { fixed: h('input', { type: 'number', step: '0.01', value: F.fixed, class: 'vg-in' }), pct: h('input', { type: 'number', step: '0.001', value: F.pct, class: 'vg-in' }), min: h('input', { type: 'number', step: '0.01', value: F.min, class: 'vg-in' }) };
  return [
    card('Opportunités', 'Ce que Vigie vous propose',
      h('div', { class: 'vg-form' }, h('label', { class: 'vg-f' }, 'Score minimum (40 à 95)', pin.minScore), h('label', { class: 'vg-f' }, 'Capital de référence (€) si portefeuille vide', pin.capitalRef), h('label', { class: 'vg-f' }, 'Propositions d\'achat ouvertes au maximum', pin.maxOpen)),
      h('div', { class: 'vg-regs' }, h('strong', null, 'Marchés balayés : '), Object.entries(REG).map(([r, t]) => h('label', { class: 'vg-chk' }, regs[r], ' ', t))),
      h('button', { class: 'btn primary', disabled: V.busy, onClick: () => run('reglages', { prefs: { minScore: pin.minScore.value, capitalRef: pin.capitalRef.value, maxOpen: pin.maxOpen.value, regions: Object.entries(regs).filter(([, i]) => i.checked).map(([r]) => r) } }, 'Réglages enregistrés') }, 'Enregistrer')),
    card('Limites de risque', 'Appliquées à la taille suggérée de chaque opportunité',
      h('div', { class: 'vg-form' }, Object.keys(LBL).map((k) => h('label', { class: 'vg-f' }, LBL[k], lin[k]))),
      h('button', { class: 'btn primary', disabled: V.busy, onClick: () => run('reglages', { limits: Object.fromEntries(Object.entries(lin).map(([k, i]) => [k, i.value])) }, 'Limites enregistrées') }, 'Enregistrer')),
    card('Frais de votre courtier', `Pour les estimations (actuellement ${feeLabel()}) ; les frais réels sont ceux que vous saisissez`,
      h('div', { class: 'vg-form' }, h('label', { class: 'vg-f' }, 'Fixe par ordre (€)', fx.fixed), h('label', { class: 'vg-f' }, 'Proportionnel (%)', fx.pct), h('label', { class: 'vg-f' }, 'Minimum (€)', fx.min)),
      h('button', { class: 'btn primary', disabled: V.busy, onClick: () => run('reglages', { fees: { fixed: fx.fixed.value, pct: fx.pct.value, min: fx.min.value } }, 'Frais enregistrés') }, 'Enregistrer')),
    card('Pause', 'Suspend les nouvelles propositions d\'achat (les propositions de vente sur vos positions continuent)',
      h('button', { class: 'btn ' + (paused ? 'primary' : 'danger'), disabled: V.busy, onClick: () => run('reglages', { paused: !paused }, paused ? 'Propositions réactivées' : 'Propositions d\'achat suspendues') }, paused ? 'Réactiver les propositions' : 'Suspendre les propositions d\'achat')),
  ];
}
