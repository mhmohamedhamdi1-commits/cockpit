// Vigie — règles pures liées à la source Alpha Vantage (vérifié le 05/12/2026) :
// Euronext Paris = suffixe .PAR ; offre gratuite : outputsize=compact (≈ 100 séances), 25 requêtes/jour, 1/s.

// Liste de départ : actions liquides et ETF non levier cotés à Paris, en euros.
export const DEFAULT_WATCHLIST = [
  { symbol: 'CW8.PAR', name: 'Amundi MSCI World UCITS ETF', type: 'etf', benchmark: true },
  { symbol: 'CAC.PAR', name: 'Amundi CAC 40 UCITS ETF', type: 'etf' },
  { symbol: 'TTE.PAR', name: 'TotalEnergies', type: 'action' },
  { symbol: 'AIR.PAR', name: 'Airbus', type: 'action' },
  { symbol: 'OR.PAR', name: "L'Oréal", type: 'action' },
  { symbol: 'SAN.PAR', name: 'Sanofi', type: 'action' },
  { symbol: 'BNP.PAR', name: 'BNP Paribas', type: 'action' },
  { symbol: 'SU.PAR', name: 'Schneider Electric', type: 'action' },
  { symbol: 'AI.PAR', name: 'Air Liquide', type: 'action' },
];
export const DAILY_BUDGET = 25, BUDGET_RESERVE = 2;

const FORBIDDEN = /(leverag|levier|\b[2-9]x\b|short|inverse|bear|daily\s*-?\s*[2-9])/i;
export const SYMBOL_RE = /^[A-Z0-9.\-]{1,15}$/;

/** Raison d'exclusion (levier, type, devise) ou null si l'instrument est dans le périmètre. */
export function outOfScope({ name = '', type = '', currency = 'EUR' }) {
  if (FORBIDDEN.test(name)) return 'Produit à levier ou inversé : hors périmètre';
  if (!['action', 'etf'].includes(type)) return 'Seuls les actions et ETF sont autorisés';
  if (currency !== 'EUR') return 'Devise autre que l\'euro : non gérée pour l\'instant';
  return null;
}

/** Réponse TIME_SERIES_DAILY → barres, ou erreur typée (RATE / SYMBOL / FORMAT). */
export function parseDaily(json) {
  if (json?.Information || json?.Note) return { error: { code: 'RATE', message: 'Limite Alpha Vantage : ' + String(json.Information ?? json.Note).slice(0, 160) } };
  if (json?.['Error Message']) return { error: { code: 'SYMBOL', message: 'Symbole refusé par Alpha Vantage' } };
  const ts = json?.['Time Series (Daily)'];
  if (!ts) return { error: { code: 'FORMAT', message: 'Réponse sans série journalière' } };
  return { bars: Object.entries(ts).map(([day, x]) => ({ day, o: +x['1. open'], h: +x['2. high'], l: +x['3. low'], c: +x['4. close'], v: +x['5. volume'] })).sort((a, b) => (a.day < b.day ? -1 : 1)) };
}

/** Réponse SYMBOL_SEARCH → résultats annotés (hors périmètre éventuel). */
export function parseSearch(json) {
  if (json?.Information || json?.Note) return { error: { code: 'RATE', message: 'Limite Alpha Vantage atteinte' } };
  return { results: (json?.bestMatches ?? []).map((m) => {
    const r = { symbol: m['1. symbol'], name: m['2. name'], type: /etf/i.test(m['3. type']) ? 'etf' : /equity/i.test(m['3. type']) ? 'action' : String(m['3. type'] ?? '').toLowerCase(), exchange: m['4. region'], currency: m['8. currency'] };
    return { ...r, horsPerimetre: outOfScope(r) };
  }) };
}
