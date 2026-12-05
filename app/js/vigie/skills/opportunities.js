// Vigie — moteur d'opportunités (achat ET vente) : méthodes documentées par la recherche, règles explicites et déterministes.
// Chaque signal renvoie son explication, sa référence et sa statistique historique sur le titre (aucune information future).
//
// Références (méthodes, pas promesses de gain) :
//   Tendance / momentum temporel ........ Moskowitz, Ooi & Pedersen (2012), « Time Series Momentum », JFE.
//   Momentum relatif 12-1 mois .......... Jegadeesh & Titman (1993), JF ; Asness, Moskowitz & Pedersen (2013), « Value and Momentum Everywhere », JF.
//   Proximité du plus haut 52 semaines ... George & Hwang (2004), « The 52-Week High and Momentum Investing », JF.
//   Volume anormalement élevé ........... Gervais, Kaniel & Mingelgrin (2001), « The High-Volume Return Premium », JF.
//   Repli dans une tendance (RSI 2) ..... Connors & Alvarez (2009), « Short Term Trading Strategies That Work » ; Lehmann (1990), QJE (retournement court terme).
//   Dérive post-résultats (PEAD) ........ Bernard & Thomas (1989), « Post-Earnings-Announcement Drift », JAR.
//   Contraction de volatilité ........... Bollinger (2001), « Bollinger on Bollinger Bands » (resserrement puis expansion).
//   Filtre de tendance du marché ........ Faber (2007), « A Quantitative Approach to Tactical Asset Allocation », JWM ; régimes de volatilité (VIX).
//   Gestion du risque ................... stops en multiples d'ATR (Wilder, 1978) ; sortie « chandelier » (Le Beau) ; taille = risque fixe / distance au stop.
import { sma, rsi, atr } from './indicators.js';
import { round2, round4, median, mean } from '../util.js';

const last = (a) => a[a.length - 1];
const pct = (a, b) => (a != null && b ? (a / b - 1) * 100 : null);

/** Ajoute (ou remplace) la barre du jour à partir de la cotation en direct. */
export function withLive(bars, q, today) {
  if (!q?.price) return bars;
  const live = { day: today, o: q.open ?? q.price, h: Math.max(q.high ?? q.price, q.price), l: Math.min(q.low ?? q.price, q.price), c: q.price, v: q.volume ?? 0, live: true };
  const out = bars.slice();
  if (out.length && out[out.length - 1].day === today) out[out.length - 1] = { ...out[out.length - 1], ...live };
  else if (!out.length || out[out.length - 1].day < today) out.push(live);
  return out;
}

/** Part de la séance écoulée (pour comparer le volume du jour à la moyenne). */
export function sessionFraction(region, now = Date.now()) {
  const us = !region || region === 'us';
  const tz = us ? 'America/New_York' : 'Europe/Paris';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]));
  const mins = Number(p.hour) * 60 + Number(p.minute);
  const [open, len] = us ? [570, 390] : [540, 510];
  return Math.min(1, Math.max(0.08, (mins - open) / len));
}

/** Extrême glissant des w valeurs PRÉCÉDENTES (file monotone, O(n)) ; null avant 20 séances. */
function rollingPrev(arr, w, cmp) {
  const out = new Array(arr.length).fill(null); const dq = []; let head = 0;
  for (let i = 0; i < arr.length; i++) {
    while (head < dq.length && dq[head] < i - w) head++;
    if (i >= 20 && head < dq.length) out[i] = arr[dq[head]];
    while (dq.length > head && cmp(arr[dq[dq.length - 1]], arr[i]) <= 0) dq.pop();
    dq.push(i);
  }
  return out;
}

/** Séries d'indicateurs calculées une fois (utilisées pour le signal du jour ET pour la statistique historique). */
export function series(bars) {
  const c = bars.map((b) => b.c), h = bars.map((b) => b.h), l = bars.map((b) => b.l), v = bars.map((b) => b.v);
  const n = c.length;
  const hi252 = rollingPrev(h, 252, (a, b) => a - b);   // plus haut des 252 séances PRÉCÉDENTES
  const lo252 = rollingPrev(l, 252, (a, b) => b - a);
  const m20 = sma(c, 20);
  const sd20 = c.map((_, i) => { if (i < 19) return null; const w = c.slice(i - 19, i + 1); const m = mean(w); return Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / 20); });
  const bbw = c.map((_, i) => (m20[i] && sd20[i] != null ? (4 * sd20[i]) / m20[i] : null));
  return { n, c, h, l, v, ma20: m20, ma50: sma(c, 50), ma150: sma(c, 150), ma200: sma(c, 200), rsi2: rsi(c, 2), rsi14: rsi(c, 14), atr14: atr(bars, 14), vol50: sma(v, 50), hi252, lo252, bbw };
}

// ---------- Détecteurs (index i, séries S, contexte) : renvoient null ou { force 0..1 } ----------
const ret = (S, i, k) => (i - k >= 0 ? S.c[i] / S.c[i - k] - 1 : null);
export const DETECTORS = {
  tendance: {
    nom: 'Tendance de fond haussière', court: 'tendance haussière confirmée', poids: 22, horizon: 40, ref: 'Moskowitz, Ooi & Pedersen (2012) — momentum temporel',
    test(S, i) {
      const c = S.c[i], a = S.ma50[i], b = S.ma150[i], d = S.ma200[i], d20 = S.ma200[i - 20];
      if (!a || !b || !d || !d20 || !S.lo252[i] || !S.hi252[i]) return null;
      if (!(c > a && a > b && b > d && d > d20 && c >= 1.25 * S.lo252[i] && c >= 0.75 * S.hi252[i])) return null;
      return { force: Math.min(1, 0.6 + (c / d - 1)) };
    },
    explain: (S, i) => `Cours au-dessus des moyennes 50, 150 et 200 jours, elles-mêmes alignées et en hausse (MM200 +${round2((S.ma200[i] / S.ma200[i - 20] - 1) * 100)} % en 20 séances) ; ${round2((S.c[i] / S.lo252[i] - 1) * 100)} % au-dessus du plus bas annuel.`,
  },
  cassure52: {
    nom: 'Cassure du plus haut de 52 semaines', court: 'franchit son plus haut annuel avec du volume', poids: 26, horizon: 40, ref: 'George & Hwang (2004) — proximité du plus haut 52 semaines',
    test(S, i, ctx) {
      const hi = S.hi252[i]; if (!hi || !S.ma50[i] || !S.vol50[i]) return null;
      const rv = (S.v[i] / S.vol50[i]) / (ctx?.frac ?? 1);
      if (!(S.c[i] >= 0.995 * hi && S.c[i] > S.ma50[i] && rv >= 1.3)) return null;
      return { force: Math.min(1, 0.5 + (rv - 1.3) / 2) };
    },
    explain: (S, i, ctx) => `Le cours (${round2(S.c[i])}) franchit le plus haut des 12 derniers mois (${round2(S.hi252[i])}) avec un volume ${round2((S.v[i] / S.vol50[i]) / (ctx?.frac ?? 1))}× la moyenne : aucun vendeur « piégé » au-dessus, les investisseurs réagissent souvent avec retard à ce niveau.`,
  },
  momentum: {
    nom: 'Momentum 12 mois (hors dernier mois) supérieur au marché', court: 'parmi les plus fortes hausses sur 12 mois', poids: 18, horizon: 60, ref: 'Jegadeesh & Titman (1993) ; Asness, Moskowitz & Pedersen (2013)',
    test(S, i, ctx) {
      if (i < 252) return null;
      const r = S.c[i - 21] / S.c[i - 252] - 1, m = ctx?.mktRet12_1 ?? 0;
      if (!(r > 0.2 && r - m > 0.1 && S.c[i] > S.ma50[i])) return null;
      return { force: Math.min(1, 0.5 + (r - m) / 0.8) };
    },
    explain: (S, i, ctx) => `Hausse de ${round2((S.c[i - 21] / S.c[i - 252] - 1) * 100)} % de il y a 12 mois à il y a 1 mois, contre ${round2((ctx?.mktRet12_1 ?? 0) * 100)} % pour l'indice : les titres les plus forts ont historiquement tendance à le rester quelques mois.`,
  },
  volume: {
    nom: 'Achats massifs (volume anormal en hausse)', court: 'achats massifs aujourd\'hui', poids: 16, horizon: 20, ref: 'Gervais, Kaniel & Mingelgrin (2001) — prime de volume élevé',
    test(S, i, ctx) {
      if (!S.vol50[i] || !S.ma50[i] || i < 1) return null;
      const rv = (S.v[i] / S.vol50[i]) / (ctx?.frac ?? 1), ch = S.c[i] / S.c[i - 1] - 1, rng = S.h[i] - S.l[i];
      const pos = rng > 0 ? (S.c[i] - S.l[i]) / rng : 1;
      if (!(rv >= 2 && ch >= 0.025 && pos >= 0.7 && S.c[i] > S.ma50[i])) return null;
      return { force: Math.min(1, 0.4 + (rv - 2) / 4 + ch * 3) };
    },
    explain: (S, i, ctx) => `Volume ${round2((S.v[i] / S.vol50[i]) / (ctx?.frac ?? 1))}× la normale avec une hausse de ${round2((S.c[i] / S.c[i - 1] - 1) * 100)} %, clôture dans le haut de la séance : signe d'achats d'investisseurs importants.`,
  },
  repli: {
    nom: 'Repli à court terme dans une tendance haussière', court: 'repli passager dans une tendance haussière', poids: 20, horizon: 7, ref: 'Connors & Alvarez (2009) — RSI(2) ; Lehmann (1990) — retournement court terme',
    test(S, i) {
      if (!S.ma200[i] || S.rsi2[i] == null || !S.ma50[i]) return null;
      if (!(S.c[i] > S.ma200[i] && S.ma50[i] > S.ma200[i] && S.rsi2[i] < 10)) return null;
      return { force: Math.min(1, 0.5 + (10 - S.rsi2[i]) / 20) };
    },
    explain: (S, i) => `RSI(2) à ${round2(S.rsi2[i])} (forte survente sur 2 séances) alors que la tendance de fond reste haussière (cours au-dessus de la MM200) : ces replis se résorbent souvent en quelques séances.`,
  },
  compression: {
    nom: 'Sortie d\'une phase de compression de volatilité', court: 'sort d\'une phase calme par le haut', poids: 14, horizon: 20, ref: 'Bollinger (2001) — resserrement des bandes',
    test(S, i) {
      if (i < 125 || S.bbw[i] == null || !S.ma50[i]) return null;
      const past = S.bbw.slice(i - 120, i - 1).filter((x) => x != null).sort((a, b) => a - b);
      const q10 = past[Math.floor(past.length * 0.1)];
      const squeezed = S.bbw.slice(i - 5, i).some((x) => x != null && x <= q10);
      const upper = S.ma20[i] + S.bbw[i] * S.ma20[i] / 2;
      if (!(squeezed && S.c[i] > upper && S.c[i] > S.ma50[i])) return null;
      return { force: 0.7 };
    },
    explain: () => 'Après une période de volatilité exceptionnellement faible (bandes de Bollinger au plus serré depuis 6 mois), le cours sort par le haut : les phases calmes précèdent souvent un mouvement directionnel.',
  },
};

/** Statistique historique d'un signal sur le titre : rendement à l'horizon après chaque apparition (début de signal). */
export function historicalEdge(S, id, ctxAt = () => ({})) {
  const D = DETECTORS[id]; const hzn = D.horizon; const rets = [];
  let prev = false;
  for (let i = 200; i < S.n - hzn; i++) {
    const on = !!D.test(S, i, ctxAt(i));
    if (on && !prev) rets.push(S.c[i + hzn] / S.c[i] - 1);
    prev = on;
  }
  if (!rets.length) return { n: 0 };
  return { n: rets.length, horizon: hzn, medianPct: round2(median(rets) * 100), winPct: round2(rets.filter((r) => r > 0).length / rets.length * 100) };
}

/** Contexte de marché (filtre de tendance + régime de volatilité). */
export function marketRegime({ idxBars, idxQuote, vix, name = 'S&P 500' }) {
  const S = idxBars?.length >= 200 ? series(idxBars) : null;
  const c = idxQuote?.price ?? S?.c.at(-1), m200 = S?.ma200.at(-1), m50 = S?.ma50.at(-1);
  const v = vix?.price ?? null;
  const reasons = [];
  if (c && m200) reasons.push(`${name} ${c > m200 ? 'au-dessus' : 'en dessous'} de sa moyenne 200 jours (${round2(pct(c, m200))} %)`);
  if (m50 && m200) reasons.push(`moyenne 50 j ${m50 > m200 ? 'au-dessus' : 'en dessous'} de la 200 j`);
  if (v != null) reasons.push(`VIX à ${round2(v)} (${v < 16 ? 'calme' : v < 25 ? 'normal' : v < 35 ? 'tension' : 'panique'})`);
  let state = 'neutre';
  if (c && m200 && m50) {
    if (c > m200 && m50 > m200 && (v == null || v < 25)) state = 'favorable';
    else if (c < m200 && (m50 < m200 || (v != null && v > 25))) state = 'défavorable';
  }
  const ret12_1 = S && S.n > 252 ? S.c[S.n - 22] / S.c[S.n - 253] - 1 : 0;
  return { state, reasons, exposure: { favorable: 1, neutre: 0.7, défavorable: 0.35 }[state], vix: v, ret12_1, ref: 'Faber (2007) ; régimes de volatilité' };
}

/** Pré-sélection rapide sur la photographie du marché (screener), avant l'analyse approfondie. */
export function snapshotScore(q, { now = Date.now(), chg52Rank = 0 } = {}) {
  if (!q?.price || !q.ma50 || !q.ma200) return { score: 0, flags: [] };
  const flags = []; let s = 0;
  const rv = q.avgVol3m ? (q.volume || 0) / q.avgVol3m / sessionFraction(q.region, now) : 0;
  if (q.price > q.ma50 && q.ma50 > q.ma200) { s += 20; flags.push('tendance'); }
  if (q.high52 && q.price >= 0.97 * q.high52) { s += 20; flags.push('proche plus haut 52 s'); }
  if (chg52Rank >= 0.8) { s += 15; flags.push('momentum 12 mois'); }
  if (rv >= 2 && (q.changePct ?? 0) >= 2) { s += 20; flags.push('volume anormal'); }
  if (q.price > q.ma200 && (q.changePct ?? 0) <= -3 && q.price > q.ma50 * 0.93) { s += 15; flags.push('repli en tendance'); }
  if (q.earningsTs && q.earningsTs < now && now - q.earningsTs < 10 * 86400e3 && (q.changePct ?? 0) >= 3) { s += 15; flags.push('réaction aux résultats'); }
  if (q.rating?.note && q.rating.note <= 2) s += 5;
  return { score: s, flags, relVol: round2(rv) };
}

/** Taille suggérée en euros (risque fixe / distance au stop, plafonnée par les limites). */
export function sizeEUR({ capital, cash, entry, stop, fx, limits, exposure = 1, heldValue = 0 }) {
  const e = entry * fx, s = stop * fx;
  const risk = capital * (limits.riskPerTradePct / 100) * exposure;
  const caps = [Math.floor(risk / Math.max(e - s, e * 0.01)), Math.floor((capital * limits.maxPositionPct / 100 - heldValue) / e), Math.floor(limits.maxOrderValue / e)];
  if (cash != null && cash > 0) caps.push(Math.floor((cash - limits.minCashReserve) / e));
  const qty = Math.max(0, Math.min(...caps));
  return { qty, amount: round2(qty * e), risk: round2(qty * (e - s)) };
}

const money = (v, cur) => `${Number(v).toLocaleString('fr-FR', { maximumFractionDigits: v >= 100 ? 2 : 3 })} ${cur === 'EUR' ? '€' : cur === 'USD' ? '$' : cur}`;
const dfr = (t) => new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' });

/** Libellé de l'indice de confiance (force et concordance des signaux — pas une probabilité de gain). */
export const confLabel = (s) => (s >= 75 ? 'Élevée' : s >= 60 ? 'Bonne' : s >= 45 ? 'Moyenne' : 'Faible');

/** Phrase de taille suggérée (ajoutée par utilisateur, selon son capital). */
export const sizeText = (size) => `Taille suggérée : ${size.qty} titre(s) ≈ ${size.amount.toLocaleString('fr-FR')} € (perte ≈ ${size.risk.toLocaleString('fr-FR')} € si le stop est touché).`;

/** Analyse approfondie d'un titre → opportunité d'ACHAT (ou null) avec explication complète. */
export function analyzeBuy({ q, bars, regime, now = Date.now(), today, limits, capital, cash, fx = 1, heldValue = 0, minScore = 60, edges = true }) {
  const B = withLive(bars, q, today);
  if (B.length < 210 || !q?.price) return null;
  const S = series(B); const i = S.n - 1;
  const frac = q.marketState === 'REGULAR' ? sessionFraction(q.region, now) : 1;
  const ctx = { frac, mktRet12_1: regime?.ret12_1 ?? 0 };
  const hits = [];
  for (const [id, D] of Object.entries(DETECTORS)) {
    const r = D.test(S, i, ctx);
    if (r) hits.push({ id, nom: D.nom, court: D.court, force: round2(r.force), poids: D.poids, explication: D.explain(S, i, ctx), reference: D.ref, horizon: D.horizon, historique: edges ? historicalEdge(S, id, () => ({ frac: 1, mktRet12_1: ctx.mktRet12_1 })) : { n: 0 } });   // statistique coûteuse : 2e passe seulement
  }
  // Dérive post-résultats : publication dans les 10 derniers jours, saut ≥ 4 % le jour de la réaction, cours qui tient.
  if (q.earningsTs && q.earningsTs < now && now - q.earningsTs < 14 * 86400e3) {
    const eDay = new Date(q.earningsTs).toISOString().slice(0, 10);
    const k = B.findIndex((b) => b.day >= eDay);
    if (k > 0) {
      const react = Math.max(B[k].c / B[k - 1].c - 1, k + 1 < B.length ? B[k + 1].c / B[k - 1].c - 1 : -1);
      if (react >= 0.04 && S.c[i] >= B[k - 1].c * 1.02) hits.push({ id: 'resultats', nom: 'Dérive après des résultats bien accueillis', court: 'résultats bien accueillis par le marché', force: round2(Math.min(1, 0.5 + react * 5)), poids: 20, horizon: 40, reference: 'Bernard & Thomas (1989) — dérive post-résultats',
        explication: `Résultats publiés le ${dfr(q.earningsTs)} : le cours a réagi de +${round2(react * 100)} % et tient ce gain ; les surprises positives continuent souvent d'être intégrées pendant plusieurs semaines.`, historique: { n: 0 } });
    }
  }
  if (!hits.length) return null;
  let score = hits.reduce((s, x) => s + x.poids * x.force, 0) + (hits.length >= 2 ? 10 : 0) + (hits.length >= 3 ? 8 : 0);
  const pour = [], contre = [], risques = [];
  const a = S.atr14[i] ?? q.price * 0.02;
  const ext = S.ma50[i] ? S.c[i] / S.ma50[i] - 1 : 0;
  // Preuve empirique sur le titre lui-même (2 ans) : bonus si le signal y a bien fonctionné, malus sinon.
  for (const x of hits) {
    const hs = x.historique;
    if (hs?.n >= 3 && hs.medianPct < 0) { score -= 10; contre.push(`Sur ce titre, « ${x.nom.toLowerCase()} » a mal fonctionné ces 2 dernières années (${hs.n} cas, médiane ${hs.medianPct} % à ${hs.horizon} séances)`); }
    else if (hs?.n >= 4 && hs.medianPct > 0 && hs.winPct >= 65) { score += 4; pour.push(`Sur ce titre, « ${x.nom.toLowerCase()} » a bien fonctionné (${hs.n} cas, ${hs.winPct} % gagnants, médiane +${hs.medianPct} % à ${hs.horizon} séances) — échantillon réduit, indicatif`); }
  }
  if (ext > 0.25) { score -= 15; contre.push(`Cours déjà ${round2(ext * 100)} % au-dessus de sa moyenne 50 jours : entrée tardive, risque de repli`); }
  const nextEarn = q.earningsTs && q.earningsTs > now ? q.earningsTs : null;
  if (nextEarn && nextEarn - now < 4 * 86400e3) { score -= 20; risques.push(`Résultats attendus le ${dfr(nextEarn)}${q.earningsEstimate ? ' (date estimée)' : ''} : fort risque d'écart de cours`); }
  else if (nextEarn) risques.push(`Prochains résultats le ${dfr(nextEarn)}${q.earningsEstimate ? ' (date estimée)' : ''}`);
  if (q.rating?.note) { if (q.rating.note <= 2) { score += 4; pour.push(`Consensus des analystes : ${q.rating.libelle} (${q.rating.note}/5)`); } else if (q.rating.note >= 3.5) { score -= 8; contre.push(`Consensus des analystes : ${q.rating.libelle} (${q.rating.note}/5)`); } }
  if (q.forwardPE && q.trailingPE && q.forwardPE < q.trailingPE * 0.85) pour.push(`Bénéfices attendus en hausse (PER ${round2(q.trailingPE)} → ${round2(q.forwardPE)} sur les estimations)`);
  if (q.trailingPE && q.trailingPE > 80) contre.push(`Valorisation élevée (PER ${round2(q.trailingPE)})`);
  if (regime) {
    if (regime.state === 'défavorable') { score *= 0.75; contre.push(`Marché défavorable : ${regime.reasons.join(', ')}`); }
    else pour.push(`Marché ${regime.state} : ${regime.reasons.join(', ')}`);
  }
  if (!q.realtime && q.marketState === 'REGULAR') risques.push(`Cours différé de ${q.delayMin ?? '?'} min : vérifiez le prix chez votre courtier`);
  score = Math.round(Math.max(0, Math.min(100, score)));
  if (score < minScore) return null;
  // Plan : stop en ATR sous le plus bas récent, objectifs en multiples du risque (R).
  const k = hits.some((x) => x.id === 'repli') ? 2 : 2.5;
  const low10 = Math.min(...S.l.slice(i - 10, i + 1));
  const stop = round4(Math.max(q.price - k * a, Math.min(low10 - 0.25 * a, q.price - 1.5 * a)));
  const R = q.price - stop;
  const levels = { entree: round4(q.price), limite: round4(q.price * 1.003), stop, objectif1: round4(q.price + 2 * R), objectif2: round4(q.price + 3 * R), stopPct: round2((stop / q.price - 1) * 100) };
  if (levels.stopPct < -10) contre.push(`Titre volatil : stop éloigné de ${-levels.stopPct} % (taille réduite en conséquence)`);
  const horizon = Math.round(median(hits.map((x) => x.horizon)));
  const size = capital ? sizeEUR({ capital, cash, entry: levels.limite, stop, fx, limits, exposure: regime?.exposure ?? 1, heldValue }) : null;
  if (size && size.qty < 1) return null;
  const changerait = [`Clôture sous ${money(stop, q.currency)} (stop) : le scénario est invalidé`, nextEarn ? `Publication des résultats le ${dfr(nextEarn)}` : null, regime?.state !== 'défavorable' ? 'Passage du marché en régime défavorable (indice sous sa MM200 et VIX > 25)' : null].filter(Boolean);
  const confiance = confLabel(score).toLowerCase();
  const synthese = `Achat proposé — ${q.name} (${q.symbol}, ${q.exchange}). Score ${score}/100, confiance ${confiance}. `
    + `Signaux : ${hits.map((x) => x.nom.toLowerCase()).join(' ; ')}. Plan : entrée vers ${money(levels.entree, q.currency)} (limite ${money(levels.limite, q.currency)}), stop ${money(stop, q.currency)} (${levels.stopPct} %), `
    + `objectifs ${money(levels.objectif1, q.currency)} puis ${money(levels.objectif2, q.currency)}, horizon ≈ ${horizon} séances.` + (size ? ' ' + sizeText(size) : '');
  // Indice de confiance (= score) et ses raisons en quelques mots, lisibles d'un coup d'œil
  const best = hits.map((x) => x.historique).filter((hs) => hs?.n >= 3).sort((x, y) => y.winPct - x.winPct)[0];
  const facteurs = [hits.length > 1 ? `${hits.length} signaux concordants` : '1 signal'];
  if (best) facteurs.push(`réussite passée ${Math.round(best.winPct)} % (${best.n} cas)`);
  if (regime) facteurs.push(`marché ${regime.state}`);
  if (nextEarn && nextEarn - now < 4 * 86400e3) facteurs.push('résultats imminents');
  if (ext > 0.25) facteurs.push('entrée tardive');
  if (q.rating?.note >= 3.5) facteurs.push('analystes négatifs'); else if (q.rating?.note && q.rating.note <= 2) facteurs.push('analystes positifs');
  const sorted = [...hits].sort((x, y) => y.poids * y.force - x.poids * x.force);
  const phrase = sorted.slice(0, 3).map((x) => x.court).join(', ');
  const resume = phrase.charAt(0).toUpperCase() + phrase.slice(1) + '.';
  return { side: 'achat', symbol: q.symbol, score, confiance, confianceLabel: confLabel(score), facteurs, resume, signaux: hits, pour, contre, risques, changerait, niveaux: levels, horizonSeances: horizon, taille: size, synthese,
    faits: { analystes: q.rating, perCourant: q.trailingPE, perEstime: q.forwardPE, capitalisation: q.marketCap, plusHaut52: q.high52, var52Pct: q.chg52Pct, prochainsResultats: nextEarn } };
}

/** Analyse d'une position détenue → proposition de VENTE (totale ou partielle) ou null. */
export function analyzeExit({ q, bars, regime, now = Date.now(), today, position, limits, capital }) {
  const B = withLive(bars, q, today);
  if (B.length < 60 || !q?.price || !position?.qty) return null;
  const S = series(B); const i = S.n - 1;
  const a = S.atr14[i] ?? q.price * 0.02;
  const avg = position.avgCostCcy ?? position.avgCost;
  const hc22 = Math.max(...S.c.slice(Math.max(0, i - 22), i + 1));
  const chandelier = hc22 - 3 * a;
  const initial = avg - 2.5 * a;
  const stop = Math.max(chandelier, initial);
  const gain = avg ? q.price / avg - 1 : 0;
  const R = 2.5 * a;
  const nextEarn = q.earningsTs && q.earningsTs > now ? q.earningsTs : null;
  const reasons = []; let qty = 0, kind = null;
  if (q.price < stop) { kind = 'vendre'; qty = position.qty; reasons.push(q.price < initial && stop === initial ? `Stop de protection touché : ${money(q.price, q.currency)} < ${money(initial, q.currency)} (prix de revient − 2,5 ATR)` : `Stop suiveur « chandelier » touché : ${money(q.price, q.currency)} < ${money(chandelier, q.currency)} (plus haut des 22 séances − 3 ATR)`); }
  else if (S.ma50[i] && S.ma50[i - 10] && S.c[i] < S.ma50[i] && S.ma50[i] < S.ma50[i - 10] && (!S.ma200[i] || S.c[i] < S.ma200[i])) { kind = 'vendre'; qty = position.qty; reasons.push('Tendance cassée : cours sous les moyennes 50 et 200 jours, MM50 en baisse'); }
  else if (gain * avg >= 2 * R && (S.rsi14[i] ?? 0) > 75 && position.qty >= 2) { kind = 'alleger'; qty = Math.floor(position.qty / 2); reasons.push(`Prise de bénéfices partielle : +${round2(gain * 100)} % (≥ 2 fois le risque initial) et RSI14 à ${round2(S.rsi14[i])} (surachat)`); }
  else if (nextEarn && nextEarn - now < 3 * 86400e3 && gain > 0.1 && position.qty >= 3) { kind = 'alleger'; qty = Math.floor(position.qty / 3); reasons.push(`Résultats le ${dfr(nextEarn)} avec +${round2(gain * 100)} % de gain latent : sécuriser une partie avant l'annonce`); }
  else if (capital && position.valueEUR && position.valueEUR / capital * 100 > limits.maxPositionPct * 1.1) { kind = 'alleger'; qty = Math.min(position.qty, Math.ceil((position.valueEUR - capital * limits.maxPositionPct / 100) / (position.valueEUR / position.qty))); reasons.push(`Ligne à ${round2(position.valueEUR / capital * 100)} % du portefeuille, au-delà de votre limite de ${limits.maxPositionPct} %`); }
  else if (regime?.state === 'défavorable' && gain < 0 && S.c[i] < (S.ma50[i] ?? Infinity)) { kind = 'vendre'; qty = position.qty; reasons.push(`Marché défavorable (${regime.reasons.join(', ')}) et position en perte sous sa MM50`); }
  if (!kind || qty < 1) return null;
  const synthese = `${kind === 'vendre' ? 'Vente proposée' : 'Allègement proposé'} — ${q.name} (${q.symbol}) : ${qty} titre(s) sur ${position.qty}. ${reasons.join(' ; ')}. Cours ${money(q.price, q.currency)}, prix de revient ${money(avg, q.currency)} (${gain >= 0 ? '+' : ''}${round2(gain * 100)} %).`;
  const resume = reasons[0].split(' : ')[0] + '.';
  return { side: 'vente', kind, symbol: q.symbol, qty, score: kind === 'vendre' ? 90 : 70, confianceLabel: confLabel(kind === 'vendre' ? 90 : 70), facteurs: [kind === 'vendre' ? 'règle de sortie déclenchée' : 'règle d\'allègement déclenchée', `${gain >= 0 ? '+' : ''}${round2(gain * 100)} % sur prix de revient`], resume, synthese, pour: reasons, contre: [kind === 'vendre' ? 'Vendre cristallise le résultat ; un rebond reste possible' : 'La tendance peut se prolonger : on ne vend qu\'une partie'],
    risques: [], changerait: [`Retour du cours au-dessus de ${money(stop, q.currency)}`], niveaux: { cours: q.price, stopSuiveur: round4(chandelier), stopInitial: round4(initial), prixRevient: round4(avg), gainPct: round2(gain * 100) } };
}

