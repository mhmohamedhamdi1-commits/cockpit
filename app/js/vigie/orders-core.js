// Vigie — règles du circuit « proposition → acceptation → exécution saisie » (fonctions PURES).
// Utilisées par l'Edge Function `vigie` (seule à écrire en base) et testées sous Node.
// Vigie ne transmet jamais d'ordre : accepter = « je passe l'ordre moi-même chez mon courtier ».
import { round2, round4, addDays, isWeekday, businessDays } from './util.js';
import { checkOrder } from './skills/portfolio-risk.js';
import { runScanner } from './skills/scanner.js';
import { decide, explain } from './skills/decision.js';
import { sizePosition } from './skills/sizing.js';

export class VigieError extends Error {
  constructor(code, message, http = 409) { super(message); this.code = code; this.http = http; }
}

/** JSON canonique (clés triées) : base de l'empreinte de la version figée d'un ordre. */
export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
}

const lagDays = (a, b) => (a >= b ? 0 : businessDays(a, b).length - 1);
const ts = (x) => (typeof x === 'number' ? x : Date.parse(x));

export function validateDraft(inst, d) {
  if (!inst) throw new VigieError('INSTRUMENT', 'Valeur inconnue : ajoutez-la d\'abord à votre liste de suivi', 400);
  if (!['action', 'etf'].includes(inst.type)) throw new VigieError('SCOPE', 'Hors périmètre : actions et ETF uniquement', 400);
  if (!['achat', 'vente'].includes(d.side)) throw new VigieError('SIDE', 'Sens invalide', 400);
  if (!['marche', 'limite'].includes(d.type)) throw new VigieError('TYPE', 'Type d\'ordre invalide (marché ou limite)', 400);
  if (!Number.isInteger(d.qty) || d.qty <= 0) throw new VigieError('QTY', 'Quantité entière positive requise', 400);
  if (d.type === 'limite' && !(d.limitPrice > 0)) throw new VigieError('LIMIT', 'Prix limite requis', 400);
}

/** Version figée d'un ordre (tout ce que l'utilisateur voit avant de décider). */
export function buildPayload(d, inst, quote) {
  if (!quote?.price) throw new VigieError('QUOTE', 'Cours indisponible : mettez à jour les cours', 409);
  return { symbol: d.symbol, isin: inst.isin ?? null, name: inst.name, side: d.side, qty: d.qty, type: d.type,
    limitPrice: d.type === 'limite' ? round4(d.limitPrice) : null, tif: d.tif === 'gtc' ? 'gtc' : 'jour',
    refPrice: quote.price, refQuoteTs: quote.ts, refQuoteLabel: quote.label };
}

/** Proposition fondée sur une clôture : valable jusqu'à la fin de la séance suivante (17 h 30 Paris ≈ 16 h 30 UTC). */
export function expiryFor(quote, t, limits) {
  const min = t + (limits.proposalTtlMin ?? 60) * 60000;
  if (quote?.freshness !== 'cloture' || !quote.day) return min;
  let d = addDays(quote.day, 1); while (!isWeekday(d)) d = addDays(d, 1);
  return Math.max(Date.parse(d + 'T16:30:00Z'), min);
}

/** Réserve liquidités / titres engagés par les ordres acceptés et pas encore entièrement saisis. */
export function withPending(pf, openOrders, exceptId, priceOf) {
  let cash = pf.cash; const positions = pf.positions.map((p) => ({ ...p }));
  for (const o of openOrders) {
    if (o.id === exceptId) continue;
    const p = o.payload; const rem = p.qty - (Number(o.filled_qty) || 0);
    if (rem <= 0) continue;
    if (p.side === 'achat') cash -= rem * (p.limitPrice ?? priceOf(p.symbol) ?? p.refPrice) * 1.001;
    else { const pos = positions.find((x) => x.symbol === p.symbol); if (pos) pos.qty -= rem; }
  }
  return { ...pf, cash: round2(cash), positions };
}

/** Contrôles juste avant l'acceptation. Lève VigieError si un contrôle échoue. */
export function preflightAccept({ order, payload, market, portfolio, limits, now, paused = false, acceptedToday = 0 }) {
  if (paused) throw new VigieError('PAUSED', 'Nouvelles acceptations suspendues (Réglages)');
  if (now > ts(order.expires_at)) throw new VigieError('EXPIRED', 'Proposition expirée : une nouvelle proposition est nécessaire');
  const q = market.quote(payload.symbol);
  if (!q.price) throw new VigieError('QUOTE', 'Cours indisponible');
  const lag = lagDays(q.day, market.lastDay());
  if (lag > (limits.maxCloseAgeDays ?? 1)) throw new VigieError('STALE', `Cours trop anciens : ${q.label} (${lag} séances de retard). Mettez à jour les cours.`);
  const drift = Math.abs(q.price / payload.refPrice - 1) * 100;
  if (drift > limits.maxPriceDriftPct) throw new VigieError('DRIFT', `Le cours a varié de ${round2(drift)} % depuis la proposition (seuil ${limits.maxPriceDriftPct} %) : actualisez la proposition`);
  const r = checkOrder({ order: payload, portfolio, limits, price: q.price, instrument: market.instrument(payload.symbol), ordersToday: acceptedToday });
  if (!r.ok) throw new VigieError('RISK', 'Contrôle de risque : ' + r.blocks.join(' ; '));
  return { quote: q, risk: r };
}

function checkDay(day, today, notBefore) {
  const d = day ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today) throw new VigieError('DAY', 'Date invalide ou dans le futur', 400);
  if (notBefore && d < notBefore) throw new VigieError('DAY', 'Date antérieure à la proposition', 400);
  return d;
}

/** Saisie d'une exécution (totale ou partielle) d'un ordre accepté. Retourne les valeurs normalisées + avertissements. */
export function validateExecution({ order, payload, held, qty, price, fees = 0, day, today, createdDay }) {
  if (!['approuve', 'partiel'].includes(order.status)) throw new VigieError('STATE', `Saisie impossible au statut « ${order.status} » : acceptez d'abord la proposition`);
  const rem = payload.qty - (Number(order.filled_qty) || 0);
  qty = Number(qty); price = Number(price); fees = Number(fees ?? 0);
  if (!Number.isInteger(qty) || qty <= 0 || qty > rem) throw new VigieError('QTY', `Quantité exécutée invalide (1 à ${rem})`, 400);
  if (!(price > 0) || !(fees >= 0)) throw new VigieError('PRICE', 'Prix ou frais invalides', 400);
  const d = checkDay(day, today, order.origin === 'saisie' ? null : createdDay);
  if (payload.side === 'vente' && qty > held) throw new VigieError('QTY', `Vous ne détenez que ${held} titre(s)`, 400);
  const warnings = [];
  if (payload.limitPrice && ((payload.side === 'achat' && price > payload.limitPrice * 1.005) || (payload.side === 'vente' && price < payload.limitPrice * 0.995))) warnings.push(`Prix saisi ${price} moins favorable que la limite proposée ${payload.limitPrice} : vérifiez votre saisie`);
  return { qty, price: round4(price), fees: round2(fees), day: d, warnings, complete: qty === rem };
}

/** Saisie directe d'une opération faite sans proposition. */
export function validateTrade({ inst, d, held, close, confirm = false, today }) {
  const qty = Number(d.qty), price = Number(d.price), fees = Number(d.fees ?? 0);
  validateDraft(inst, { symbol: d.symbol, side: d.side, qty, type: 'limite', limitPrice: price });
  if (!(fees >= 0)) throw new VigieError('PRICE', 'Frais invalides', 400);
  const day = checkDay(d.day, today, null);
  if (d.side === 'vente' && qty > held) throw new VigieError('QTY', `Vous ne détenez que ${held} titre(s) de ${d.symbol}`, 400);
  if (close && Math.abs(price / close.c - 1) > 0.15 && !confirm) throw new VigieError('CHECK', `Prix ${price} éloigné de plus de 15 % de la clôture du ${close.day} (${close.c}) : confirmez si c'est correct`, 422);
  return { qty, price: round4(price), fees: round2(fees), day };
}

export function aggregateFills(fills) {
  const q = fills.reduce((s, f) => s + Number(f.qty), 0), v = fills.reduce((s, f) => s + Number(f.qty) * Number(f.price), 0), fe = fills.reduce((s, f) => s + Number(f.fees), 0);
  return { filled_qty: q, avg_fill_price: q ? round4(v / q) : null, fees: round2(fe) };
}

const reasonsOf = (d, synthese) => ({ synthese: synthese ?? explain(d), pour: d.pour, contre: d.contre, risques: d.risques, changerait: d.changerait, couts: d.couts });
const analysisOf = (d) => ({ timing: d.timing, dimensionnement: d.dimensionnement, controleRisque: d.controleRisque, cours: d.cours, achatInfo: d.achatInfo, venteInfo: d.venteInfo });

/** Propositions automatiques du jour : valeurs retenues par le scanner + positions détenues, hors valeurs déjà en cours. */
export function dailyProposals(ctx, { busySymbols = new Set() } = {}) {
  if (!ctx.market.instruments().length) return [];
  const scan = runScanner(ctx).resultat;
  const symbols = new Set([...scan.retenus, ...ctx.portfolio.positions.map((p) => p.symbol)]);
  const out = [];
  for (const s of symbols) {
    if (busySymbols.has(s)) continue;
    let d; try { d = decide(ctx, s, { scan }); } catch { continue; }
    if (d.ordre) out.push({ draft: d.ordre, reasons: reasonsOf(d), analysis: analysisOf(d) });
  }
  return out;
}

/** Proposition demandée depuis l'écran Analyse (même si la condition d'entrée n'est pas remplie : l'utilisateur décide). */
export function requestedProposal(ctx, symbol) {
  const d = decide(ctx, symbol);
  const q = ctx.market.quote(symbol);
  if (!q.price) throw new VigieError('QUOTE', 'Cours indisponible : mettez à jour les cours');
  const held = ctx.portfolio.positions.find((x) => x.symbol === symbol);
  const lim = round2(q.price * 1.002);
  const draft = d.ordre ?? (held ? { symbol, side: 'vente', qty: held.qty, type: 'limite', limitPrice: round2(q.price * 0.995), tif: 'jour' }
    : { symbol, side: 'achat', qty: Math.max(1, sizePosition({ portfolio: ctx.portfolio, symbol, price: lim, invalidation: d.timing?.invalidation ?? null, limits: ctx.limits }).qty), type: 'limite', limitPrice: lim, tif: 'jour' });
  return { draft, reasons: reasonsOf(d, d.ordre ? undefined : `À votre demande — la synthèse conclut « ${d.conclusion} »`), analysis: analysisOf(d) };
}

/** Comparaison avec le relevé saisi par l'utilisateur. */
export function reconcileDiffs(pf, { cash, positions = {} }) {
  const ecarts = [];
  if (cash !== '' && cash != null && Math.abs(Number(cash) - pf.cash) > 0.01) ecarts.push({ type: 'liquidités', app: pf.cash, releve: round2(Number(cash)), ecart: round2(Number(cash) - pf.cash) });
  for (const [sym, qty] of Object.entries(positions)) {
    if (qty === '' || qty == null) continue;
    const mine = pf.positions.find((x) => x.symbol === sym)?.qty ?? 0;
    if (Math.abs(Number(qty) - mine) > 1e-9) ecarts.push({ type: 'position', symbol: sym, app: mine, releve: Number(qty), ecart: Number(qty) - mine });
  }
  return ecarts;
}

// ---------- Marché en direct : validation en un geste, positions multi-devises ----------

/** Validation d'une proposition par l'utilisateur : il indique la quantité réellement achetée/vendue (et le prix). */
export function validateValidation({ order, payload, held, qty, price, fees = 0, day, today }) {
  if (order.status !== 'propose') throw new VigieError('STATE', `Validation impossible au statut « ${order.status} »`);
  qty = Number(qty); price = Number(price); fees = Number(fees ?? 0);
  if (!Number.isInteger(qty) || qty <= 0) throw new VigieError('QTY', 'Quantité entière positive requise', 400);
  if (!(price > 0) || !(fees >= 0)) throw new VigieError('PRICE', 'Prix ou frais invalides', 400);
  const d = checkDay(day, today, null);
  if (payload.side === 'vente' && qty > held) throw new VigieError('QTY', `Vous ne détenez que ${held} titre(s)`, 400);
  const warnings = [];
  if (payload.refPrice && Math.abs(price / payload.refPrice - 1) > 0.05) warnings.push(`Prix saisi à ${round2((price / payload.refPrice - 1) * 100)} % du cours de la proposition : vérifiez votre saisie`);
  return { qty, price: round4(price), fees: round2(fees), day: d, warnings };
}

/** Exécutions → euros (prix × taux du jour de l'opération) pour le registre. */
export const fillsEUR = (fills) => fills.map((f) => ({ ...f, priceCcy: Number(f.price), price: Number(f.price) * Number(f.fx || 1), qty: Number(f.qty), fees: Number(f.fees) }));

/** Positions dans la devise du titre : quantité et prix de revient moyen (hors frais), pour les seuils de vente. */
export function positionsCcy(fills) {
  const P = new Map();
  for (const f of [...fills].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))) {
    const p = P.get(f.symbol) ?? { symbol: f.symbol, currency: f.currency || 'EUR', qty: 0, cost: 0 };
    const q = Number(f.qty), px = Number(f.priceCcy ?? f.price);
    if (f.side === 'achat') { p.cost += q * px; p.qty += q; } else { const avg = p.qty ? p.cost / p.qty : 0; p.cost -= avg * q; p.qty -= q; if (p.qty < 1e-9) { p.qty = 0; p.cost = 0; } }
    P.set(f.symbol, p);
  }
  return Object.fromEntries([...P.values()].map((p) => [p.symbol, { ...p, avgCostCcy: p.qty ? round4(p.cost / p.qty) : null }]));
}
