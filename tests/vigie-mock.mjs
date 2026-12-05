// Données FICTIVES de la brique Vigie pour les tests d'interface (fausse API) + fausse Edge Function « vigie ».
const U = '00000000-0000-4000-8000-0000000000aa';
const iso = (t) => new Date(t).toISOString();

function businessDays(n, endDay) {
  const out = []; let t = Date.parse(endDay + 'T12:00:00Z');
  while (out.length < n) { const d = new Date(t); if (d.getUTCDay() % 6) out.unshift(d.toISOString().slice(0, 10)); t -= 86400000; }
  return out;
}
function lastClose() { let t = Date.now() - 86400000; for (;;) { const d = new Date(t); if (d.getUTCDay() % 6) return d.toISOString().slice(0, 10); t -= 86400000; } }

export function vigieMockRows() {
  const day = lastClose();
  const days = businessDays(110, day);
  const inst = [
    { symbol: 'CW8.PAR', name: 'Amundi MSCI World UCITS ETF', type: 'etf', currency: 'EUR', exchange: 'Euronext Paris', isin: null, last_fetch_at: iso(Date.now()), last_error: null },
    { symbol: 'TTE.PAR', name: 'TotalEnergies', type: 'action', currency: 'EUR', exchange: 'Euronext Paris', isin: null, last_fetch_at: iso(Date.now()), last_error: null },
    { symbol: 'AI.PAR', name: 'Air Liquide', type: 'action', currency: 'EUR', exchange: 'Euronext Paris', isin: null, last_fetch_at: iso(Date.now()), last_error: null },
  ];
  const bars = [];
  inst.forEach((i, k) => days.forEach((d, j) => { const c = [700, 80, 190][k] * (1 + j * 0.0012) + Math.sin(j / 4 + k) * [6, 1, 2][k]; bars.push({ symbol: i.symbol, day: d, o: c * 0.998, h: c * 1.01, l: c * 0.99, c: Math.round(c * 100) / 100, v: [9000, 3e6, 8e5][k] }); }));
  const close = (s) => bars.filter((b) => b.symbol === s).at(-1).c;
  const t0 = Date.now() - 20 * 86400000;
  const oProp = { id: 'o-prop', user_id: U, status: 'propose', version: 1, origin: 'proposition', symbol: 'AI.PAR', expires_at: iso(Date.now() + 86400000), filled_qty: 0, avg_fill_price: null, fees: 0, status_reason: null, created_at: iso(Date.now() - 3600e3), updated_at: iso(Date.now() - 3600e3),
    reasons: { synthese: 'Proposition d\'ACHAT — Air Liquide. Pour : Contexte : tendance haussière.', pour: ['Contexte : tendance haussière'], contre: ['RSI14 élevé (68)'], risques: ['Scénario d\'invalidation : clôture sous 180'], changerait: ['Clôture sous 180 avant l\'exécution'] },
    analysis: { achatInfo: { zone: { bas: close('AI.PAR') * 0.99, haut: close('AI.PAR') * 1.003 }, prixLimite: close('AI.PAR') * 1.003, invalidation: 180, objectif: 205, horizonSeances: 20, risqueEnDevise: 30, rachat: false } } };
  const oTicket = { ...oProp, id: 'o-ticket', status: 'approuve', symbol: 'TTE.PAR', origin: 'demande', status_reason: 'Acceptée : à passer vous-même chez votre courtier, puis à saisir ici', analysis: { achatInfo: { zone: { bas: 78, haut: close('TTE.PAR') * 1.002 }, prixLimite: close('TTE.PAR') * 1.002, invalidation: 75, objectif: 90, horizonSeances: 20, risqueEnDevise: 25 } } };
  const oDone = { ...oProp, id: 'o-done', status: 'execute', symbol: 'CW8.PAR', origin: 'saisie', filled_qty: 3, avg_fill_price: 690, fees: 2, status_reason: 'Exécution saisie par vous', created_at: iso(t0), reasons: { synthese: 'Opération saisie directement (sans proposition)' }, analysis: null };
  const pay = (o, side, qty, lim) => ({ order_id: o.id, user_id: U, version: 1, hash: 'h-' + o.id, created_at: o.created_at, payload: { symbol: o.symbol, isin: null, name: inst.find((i) => i.symbol === o.symbol).name, side, qty, type: 'limite', limitPrice: Math.round(lim * 100) / 100, tif: 'jour', refPrice: close(o.symbol), refQuoteTs: Date.now(), refQuoteLabel: `Clôture du ${day.split('-').reverse().join('/')} (Alpha Vantage)` } });
  return {
    vigie_instruments: inst, vigie_bars: bars,
    vigie_watchlist: inst.map((i, k) => ({ user_id: U, symbol: i.symbol, benchmark: k === 0, added_at: iso(t0) })),
    vigie_settings: [{ user_id: U, limits: {}, fees: { fixed: 1, pct: 0.05, min: 1 }, paused: false }],
    vigie_cash: [{ id: 'c1', user_id: U, type: 'depot', amount: 5000, day: days[days.length - 25], note: null, created_at: iso(t0 - 86400000) }],
    vigie_fills: [{ id: 'f1', user_id: U, order_id: 'o-done', symbol: 'CW8.PAR', side: 'achat', qty: 3, price: 690, fees: 2, day: days[days.length - 20], created_at: iso(t0) }],
    vigie_orders: [oProp, oTicket, oDone],
    vigie_order_versions: [pay(oProp, 'achat', 2, close('AI.PAR') * 1.003), pay(oTicket, 'achat', 10, close('TTE.PAR') * 1.002), pay(oDone, 'achat', 3, 690)],
    vigie_approvals: [], vigie_audit: [{ id: 1, user_id: U, at: iso(Date.now() - 3600e3), actor: 'système:surveillance', action: 'proposition', order_id: 'o-prop', details: null }],
  };
}

/** Fausse Edge Function : reproduit les effets visibles des principales actions (aucune règle complète). */
export function vigieFunction(b, db) {
  const o = (id) => db.vigie_orders.find((x) => x.id === id);
  const ver = (id) => db.vigie_order_versions.find((v) => v.order_id === id);
  db.vigieCalls = [...(db.vigieCalls || []), b.action];
  switch (b.action) {
    case 'etat': return { ok: true, usage: { utilisees: 3, budget: 25 }, aMettreAJour: [], cleConfiguree: true };
    case 'rafraichir': return { misAJour: [], erreurs: [], arret: null, propositions: 0, budget: { utilisees: 3, budget: 25 } };
    case 'analyser': return { propositions: 0 };
    case 'accepter': {
      const x = o(b.id); if (!x || x.status !== 'propose') return { __status: 409, error: 'Proposition déjà traitée', code: 'RACE' };
      if (b.versionHash !== ver(b.id).hash) return { __status: 409, error: 'La proposition a changé', code: 'VERSION' };
      Object.assign(x, { status: 'approuve', status_reason: 'Acceptée : à passer vous-même chez votre courtier, puis à saisir ici' }); return { id: x.id, status: 'approuve' };
    }
    case 'refuser': { const x = o(b.id); x.status = 'refuse'; return { id: x.id, status: 'refuse' }; }
    case 'execution': {
      const x = o(b.id); const p = ver(b.id).payload;
      db.vigie_fills.push({ id: 'f' + db.vigie_fills.length + 1, user_id: U, order_id: x.id, symbol: p.symbol, side: p.side, qty: b.qty, price: b.price, fees: b.fees, day: b.day, created_at: iso(Date.now()) });
      x.filled_qty = Number(x.filled_qty) + b.qty; x.avg_fill_price = b.price; x.fees = Number(x.fees) + b.fees; x.status = x.filled_qty >= p.qty ? 'execute' : 'partiel';
      return { id: x.id, status: x.status, warnings: [] };
    }
    case 'non_execute': { const x = o(b.id); x.status = 'annule'; return { id: x.id, status: 'annule' }; }
    case 'versement': db.vigie_cash.push({ id: 'c' + (db.vigie_cash.length + 1), user_id: U, type: b.type, amount: b.amount, day: b.day, note: null, created_at: iso(Date.now()) }); return { ok: true };
    case 'releve': return { ecarts: Number(b.cash) === 5000 ? [] : [{ type: 'liquidités', app: 0, releve: Number(b.cash), ecart: 1 }], at: iso(Date.now()) };
    case 'recherche': return { resultats: [{ symbol: 'DSY.PAR', name: 'Dassault Systèmes', type: 'action', exchange: 'Paris', currency: 'EUR', horsPerimetre: null }, { symbol: 'LWLD.PAR', name: 'Amundi MSCI World (2x) Leveraged', type: 'etf', exchange: 'Paris', currency: 'EUR', horsPerimetre: 'Produit à levier ou inversé : hors périmètre' }] };
    default: return { ok: true };
  }
}
