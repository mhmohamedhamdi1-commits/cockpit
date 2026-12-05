// Vigie — source de marché SANS CLÉ : Yahoo Finance (API publique non officielle, usage personnel).
// Vérifié le 05/12/2026 depuis le serveur : screener (univers complet filtré), cotations groupées (v7, jusqu'à ~200 titres
// par appel ; actions US : « Nasdaq Real Time Price »), historiques journaliers (v8), actualités (recherche).
// Ce module ne contient que des fonctions pures ou à `fetch` injecté : utilisé par l'Edge Function, testé sous Node.

export const YH_SOURCE = Object.freeze({ id: 'yahoo', nom: 'Yahoo Finance (API publique non officielle)', type: 'cotations', url: 'https://finance.yahoo.com' });
export const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36', Accept: 'application/json,text/plain,*/*' };

// Univers balayé automatiquement (aucune liste à constituer) : US en priorité + grandes places européennes.
export const REGIONS = { us: 'États-Unis', fr: 'France', de: 'Allemagne', nl: 'Pays-Bas', gb: 'Royaume-Uni', ch: 'Suisse', it: 'Italie', es: 'Espagne', be: 'Belgique', se: 'Suède', dk: 'Danemark', fi: 'Finlande', ca: 'Canada', jp: 'Japon', au: 'Australie', hk: 'Hong Kong' };
// Devise de cotation par région : les seuils du screener (capitalisation, prix) sont exprimés en devise locale (pence à Londres).
export const REGION_CCY = { us: 'USD', fr: 'EUR', de: 'EUR', nl: 'EUR', it: 'EUR', es: 'EUR', be: 'EUR', fi: 'EUR', gb: 'GBp', ch: 'CHF', se: 'SEK', dk: 'DKK', ca: 'CAD', jp: 'JPY', au: 'AUD', hk: 'HKD' };
/** Seuils locaux d'une région à partir de seuils en euros (fx = euros pour 1 unité de devise). */
export function localThresholds(region, fx, { minCapEUR = 2e9, minPriceEUR = 2, minAvgVolume = 100000 } = {}) {
  const ccy = REGION_CCY[region] ?? 'USD';
  const perEUR = ccy === 'GBp' ? 100 / (fx.GBP || 1.2) : 1 / (fx[ccy] || 1);
  return { regions: [region], minMarketCap: Math.round(minCapEUR * perEUR), minPrice: Math.round(minPriceEUR * perEUR * 100) / 100, minAvgVolume };
}
export const DEFAULT_SCAN = Object.freeze({ regions: ['us', 'fr', 'de', 'nl', 'gb', 'ch', 'it', 'es', 'ca', 'jp', 'au', 'hk'], minMarketCap: 2e9, minAvgVolume: 300000, minPrice: 5 });
export const INDEXES = { spx: '^GSPC', vix: '^VIX', eu: '^STOXX50E', ndx: '^NDX' };
export const FX_PAIRS = { USD: 'EURUSD=X', GBP: 'EURGBP=X', CHF: 'EURCHF=X', SEK: 'EURSEK=X', DKK: 'EURDKK=X', NOK: 'EURNOK=X', CAD: 'EURCAD=X', JPY: 'EURJPY=X', HKD: 'EURHKD=X', AUD: 'EURAUD=X' };

// Région d'un titre d'après le suffixe Yahoo (le champ « region » renvoyé suit la requête, pas le titre).
const SUFFIX = { PA: 'fr', DE: 'de', F: 'de', AS: 'nl', L: 'gb', SW: 'ch', MI: 'it', MC: 'es', BR: 'be', ST: 'se', CO: 'dk', HE: 'fi', TO: 'ca', V: 'ca', T: 'jp', AX: 'au', HK: 'hk' };
export function regionOf(symbol) {
  const s = String(symbol || '');
  if (s.startsWith('^') || s.endsWith('=X')) return null;
  const m = s.match(/\.([A-Z]{1,3})$/);
  return m ? SUFFIX[m[1]] ?? 'autre' : 'us';
}

/** Note analystes « 2.2 - Buy » → { note: 2.2, libelle: 'Achat' } (1 = achat fort … 5 = vente). */
export function parseRating(s) {
  if (!s) return null;
  const m = String(s).match(/^([\d.]+)\s*-\s*(.+)$/); if (!m) return null;
  const FR = { 'strong buy': 'Achat fort', buy: 'Achat', hold: 'Conserver', underperform: 'Sous-performance', sell: 'Vente', 'strong sell': 'Vente forte' };
  return { note: Number(m[1]), libelle: FR[m[2].trim().toLowerCase()] ?? m[2].trim() };
}

/** Cotation Yahoo → objet normalisé (prix en unités de la devise : pence GBp convertis en GBP). */
export function normQuote(q) {
  if (!q || !q.symbol) return null;
  const pence = q.currency === 'GBp' || q.currency === 'GBX';
  const k = pence ? 0.01 : 1;
  const px = (v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v) * k);
  const src = String(q.quoteSourceName || '');
  return {
    symbol: q.symbol, name: q.longName || q.shortName || q.symbol, exchange: q.fullExchangeName || q.exchange || '', region: regionOf(q.symbol),
    currency: pence ? 'GBP' : String(q.currency || 'USD').toUpperCase(), type: q.quoteType === 'ETF' ? 'etf' : 'action',
    price: px(q.regularMarketPrice), change: px(q.regularMarketChange), changePct: q.regularMarketChangePercent ?? null,
    open: px(q.regularMarketOpen), high: px(q.regularMarketDayHigh), low: px(q.regularMarketDayLow), prevClose: px(q.regularMarketPreviousClose),
    volume: q.regularMarketVolume ?? null, avgVol3m: q.averageDailyVolume3Month ?? null, avgVol10d: q.averageDailyVolume10Day ?? null,
    marketCap: q.marketCap ?? null, ma50: px(q.fiftyDayAverage), ma200: px(q.twoHundredDayAverage), high52: px(q.fiftyTwoWeekHigh), low52: px(q.fiftyTwoWeekLow),
    chg52Pct: q.fiftyTwoWeekChangePercent ?? null, earningsTs: q.earningsTimestamp ? q.earningsTimestamp * 1000 : null, earningsEstimate: !!q.isEarningsDateEstimate,
    trailingPE: q.trailingPE ?? null, forwardPE: q.forwardPE ?? null, epsTTM: q.epsTrailingTwelveMonths ?? null, epsForward: q.epsForward ?? null,
    rating: parseRating(q.averageAnalystRating), marketState: q.marketState || null, time: q.regularMarketTime ? q.regularMarketTime * 1000 : null,
    source: src, delayMin: q.exchangeDataDelayedBy ?? null, realtime: /real\s*time/i.test(src),
    postPrice: px(q.postMarketPrice), prePrice: px(q.preMarketPrice),
  };
}

/** Étiquette honnête de fraîcheur d'un cours. */
export function freshnessLabel(q, now = Date.now()) {
  if (!q?.price) return 'Indisponible';
  const t = q.time ? new Date(q.time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' }) : '';
  const open = q.marketState === 'REGULAR';
  if (!open) return `Marché fermé — dernier cours ${t}`;
  if (q.realtime) return `Temps réel (${q.source}) ${t}`;
  return `Différé de ${q.delayMin ?? '?'} min (${q.source || 'Yahoo'}) ${t}`;
}

/** Historique v8 → barres journalières (les valeurs nulles sont ignorées, jamais remplacées par 0). */
export function chartToBars(json) {
  const r = json?.chart?.result?.[0];
  if (!r?.timestamp) return { bars: [], meta: r?.meta ?? null };
  const q = r.indicators?.quote?.[0] || {};
  const pence = r.meta?.currency === 'GBp' || r.meta?.currency === 'GBX'; const k = pence ? 0.01 : 1;
  const tz = (r.meta?.gmtoffset ?? 0) * 1000;
  const bars = [];
  r.timestamp.forEach((ts, i) => {
    const c = q.close?.[i]; if (c == null) return;
    bars.push({ day: new Date(ts * 1000 + tz).toISOString().slice(0, 10), o: (q.open?.[i] ?? c) * k, h: (q.high?.[i] ?? c) * k, l: (q.low?.[i] ?? c) * k, c: c * k, v: q.volume?.[i] ?? 0 });
  });
  // une seule barre par jour (la dernière gagne)
  const by = new Map(); for (const b of bars) by.set(b.day, b);
  return { bars: [...by.values()], meta: r.meta };
}

/** Corps de requête du screener : univers liquide d'une ou plusieurs régions. */
export function screenerBody({ regions, minMarketCap, minAvgVolume, minPrice }, { offset = 0, size = 250, sortField = 'intradaymarketcap', sortType = 'DESC' } = {}) {
  const reg = regions.length === 1 ? { operator: 'eq', operands: ['region', regions[0]] } : { operator: 'or', operands: regions.map((r) => ({ operator: 'eq', operands: ['region', r] })) };
  return { size, offset, sortField, sortType, quoteType: 'EQUITY', userId: '', userIdType: 'guid',
    query: { operator: 'AND', operands: [reg, { operator: 'gt', operands: ['intradaymarketcap', minMarketCap] }, { operator: 'gt', operands: ['avgdailyvol3m', minAvgVolume] }, { operator: 'gt', operands: ['intradayprice', minPrice] }] } };
}

/** Client Yahoo (cookie + jeton « crumb » requis pour v7 et le screener). */
export function yahooClient({ fetchFn = fetch, session = null, timeoutMs = 12000 } = {}) {
  let S = session;   // { cookie, crumb, at }
  const get = (u, o = {}) => fetchFn(u, { ...o, headers: { ...UA, ...(S?.cookie ? { cookie: S.cookie } : {}), ...(o.headers || {}) }, signal: AbortSignal.timeout(timeoutMs) });
  async function auth(force = false) {
    if (S?.crumb && !force && Date.now() - (S.at || 0) < 6 * 3600e3) return S;
    const r = await fetchFn('https://fc.yahoo.com', { headers: UA, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    const cookies = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get('set-cookie') || '']).map((c) => c.split(';')[0]).filter(Boolean).join('; ');
    const c = await fetchFn('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { ...UA, cookie: cookies }, signal: AbortSignal.timeout(timeoutMs) });
    const crumb = (await c.text()).trim();
    if (!c.ok || !crumb || crumb.length > 30 || /</.test(crumb)) throw new Error('Jeton Yahoo indisponible');
    S = { cookie: cookies, crumb, at: Date.now() };
    return S;
  }
  async function withAuth(fn) {
    await auth();
    try { return await fn(); } catch (e) { if (e.status === 401 || e.status === 403) { await auth(true); return fn(); } throw e; }
  }
  const json = async (r) => { if (!r.ok) { const e = new Error(`Yahoo ${r.status}`); e.status = r.status; throw e; } return r.json(); };
  return {
    get session() { return S; },
    auth,
    async screener(cfg, opts) {
      return withAuth(async () => {
        const j = await json(await get(`https://query2.finance.yahoo.com/v1/finance/screener?crumb=${encodeURIComponent(S.crumb)}&lang=en-US&region=US&formatted=false`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(screenerBody(cfg, opts)) }));
        const res = j?.finance?.result?.[0];
        return { total: res?.total ?? 0, quotes: (res?.quotes || []).map(normQuote).filter(Boolean) };
      });
    },
    async quotes(symbols) {
      const out = [];
      for (let i = 0; i < symbols.length; i += 150) {
        const part = symbols.slice(i, i + 150);
        const j = await withAuth(async () => json(await get(`https://query2.finance.yahoo.com/v7/finance/quote?symbols=${part.map(encodeURIComponent).join(',')}&crumb=${encodeURIComponent(S.crumb)}&formatted=false`)));
        out.push(...(j?.quoteResponse?.result || []).map(normQuote).filter(Boolean));
      }
      return out;
    },
    async chart(symbol, range = '2y') {
      for (const host of ['query1', 'query2']) {
        try { const r = await get(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&includePrePost=false`); if (r.ok) return chartToBars(await r.json()); } catch { /* hôte suivant */ }
      }
      return { bars: [], meta: null };
    },
    async news(symbol, n = 4) {
      try {
        const r = await get(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(symbol)}&quotesCount=0&newsCount=${n}`);
        if (!r.ok) return [];
        const j = await r.json();
        return (j.news || []).map((x) => ({ titre: String(x.title || '').slice(0, 220), source: String(x.publisher || '').slice(0, 60), url: x.link || null, publieLe: x.providerPublishTime ? x.providerPublishTime * 1000 : null }));
      } catch { return []; }
    },
  };
}

/** Taux de conversion : euros pour 1 unité de devise (à partir des paires EURxxx=X). */
export function fxTable(quotes) {
  const t = { EUR: 1 };
  for (const [cur, pair] of Object.entries(FX_PAIRS)) { const q = quotes.find((x) => x.symbol === pair); if (q?.price) t[cur] = 1 / q.price; }
  return t;
}
