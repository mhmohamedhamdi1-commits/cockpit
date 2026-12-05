// Données FICTIVES de la brique Vigie (marché en direct) pour les tests d'interface + fausse Edge Function « vigie ».
const U = '00000000-0000-4000-8000-0000000000aa';
const iso = (t) => new Date(t).toISOString();
function days(n) { const out = []; let t = Date.now() - 86400000; while (out.length < n) { const d = new Date(t); if (d.getUTCDay() % 6) out.unshift(d.toISOString().slice(0, 10)); t -= 86400000; } return out; }
const quote = (symbol, name, price, currency = 'USD', extra = {}) => ({ symbol, name, exchange: currency === 'USD' ? 'NasdaqGS' : 'Paris', region: currency === 'USD' ? 'us' : 'fr', currency, price, changePct: 1.2, marketState: 'REGULAR', realtime: currency === 'USD', source: currency === 'USD' ? 'Nasdaq Real Time Price' : 'Delayed Quote', delayMin: 15, time: Date.now(), label: currency === 'USD' ? 'Temps réel (Nasdaq Real Time Price)' : 'Différé de 15 min', ...extra });

export function vigieMockRows() {
  const d = days(300);
  const pack = (base) => { const c = d.map((_, i) => base * (1 + i * 0.002) + Math.sin(i / 5) * base * 0.02); return { d, o: c, h: c.map((x) => x * 1.01), l: c.map((x) => x * 0.99), c, v: c.map(() => 1e6) }; };
  const nvda = quote('NVDA', 'NVIDIA Corporation', 140), mc = quote('MC.PA', 'LVMH', 600, 'EUR'), aapl = quote('AAPL', 'Apple Inc.', 230);
  const t0 = Date.now() - 20 * 86400000;
  const sig = [{ id: 'cassure52', nom: 'Cassure du plus haut de 52 semaines', force: 0.8, poids: 26, explication: 'Le cours franchit le plus haut des 12 derniers mois avec un volume 2× la moyenne.', reference: 'George & Hwang (2004)', horizon: 40, historique: { n: 6, horizon: 40, medianPct: 9.4, winPct: 83 } },
    { id: 'tendance', nom: 'Tendance de fond haussière', force: 0.9, poids: 22, explication: 'Cours au-dessus des moyennes 50, 150 et 200 jours alignées.', reference: 'Moskowitz, Ooi & Pedersen (2012)', horizon: 40, historique: { n: 0 } }];
  const buy = { id: 'o-buy', user_id: U, status: 'propose', version: 1, origin: 'proposition', symbol: 'NVDA', expires_at: iso(Date.now() + 86400000), filled_qty: 0, avg_fill_price: null, fees: 0, status_reason: null, created_at: iso(Date.now() - 600e3), updated_at: iso(Date.now() - 600e3),
    reasons: { synthese: 'Achat proposé — NVIDIA Corporation (NVDA, NasdaqGS). Score 82/100, confiance élevée.', pour: ['Marché favorable : S&P 500 au-dessus de sa MM200'], contre: ['Valorisation élevée (PER 55)'], risques: ['Prochains résultats le 19/02'], changerait: ['Clôture sous 131 $ (stop)'] },
    analysis: { score: 82, confiance: 'élevée', confianceLabel: 'Élevée', region: 'us', resume: 'Franchit son plus haut annuel avec du volume, tendance haussière confirmée.', facteurs: ['2 signaux concordants', 'réussite passée 83 % (6 cas)', 'marché favorable'], kind: 'achat', signaux: sig, niveaux: { entree: 140, limite: 140.42, stop: 131, objectif1: 158, objectif2: 167, stopPct: -6.4 }, taille: { qty: 7, amount: 905, risk: 58 }, horizon: 40, faits: { analystes: { note: 1.7, libelle: 'Achat' }, perCourant: 55, perEstime: 38, var52Pct: 60, capitalisation: 3.4e12 }, actualites: [{ titre: 'Nvidia annonce une nouvelle puce', source: 'Reuters', url: 'https://example.com', publieLe: Date.now() - 3600e3 }], fx: 0.92 } };
  const world = { ...buy, id: 'o-world', symbol: 'BNZL.L', analysis: { ...buy.analysis, score: 58, confianceLabel: 'Moyenne', region: 'gb', resume: 'Parmi les plus fortes hausses sur 12 mois, tendance haussière confirmée.', facteurs: ['2 signaux concordants', 'marché neutre'], niveaux: { entree: 30, limite: 30.1, stop: 28, objectif1: 34, objectif2: 36, stopPct: -6.7 }, taille: { qty: 20, amount: 720, risk: 48 } } };
  const sell = { ...buy, id: 'o-sell', symbol: 'MC.PA', reasons: { synthese: 'Vente proposée — LVMH (MC.PA) : 5 titre(s) sur 5. Stop suiveur « chandelier » touché.', pour: ['Stop suiveur touché'], contre: ['Un rebond reste possible'], risques: [], changerait: ['Retour au-dessus de 610 €'] },
    analysis: { score: 90, confianceLabel: 'Élevée', region: 'fr', resume: 'Stop suiveur « chandelier » touché.', facteurs: ['règle de sortie déclenchée', '-3,2 % sur prix de revient'], kind: 'vendre', niveaux: { cours: 600, stopSuiveur: 610, stopInitial: 560, prixRevient: 620, gainPct: -3.2 }, fx: 1 } };
  const done = { ...buy, id: 'o-done', status: 'execute', symbol: 'MC.PA', origin: 'saisie', filled_qty: 5, avg_fill_price: 620, fees: 3, status_reason: 'Saisie directe', created_at: iso(t0), updated_at: iso(t0), reasons: { synthese: 'Saisie' }, analysis: { kind: 'achat' } };
  const ver = (o, side, qty, cur, px) => ({ order_id: o.id, user_id: U, version: 1, hash: 'h-' + o.id, created_at: o.created_at, payload: { symbol: o.symbol, name: o.symbol === 'NVDA' ? 'NVIDIA Corporation' : 'LVMH', exchange: cur === 'USD' ? 'NasdaqGS' : 'Paris', currency: cur, side, qty, type: 'limite', limitPrice: px, refPrice: px, refQuoteTs: Date.now(), refQuoteLabel: 'Temps réel', fx: cur === 'USD' ? 0.92 : 1 } });
  return {
    vigie_settings: [{ user_id: U, limits: { prefs: { minScore: 65, capitalRef: 10000, maxOpen: 12, regions: ['us', 'fr'] } }, fees: { fixed: 1, pct: 0.05, min: 1 }, paused: false }],
    vigie_cash: [{ id: 'c1', user_id: U, type: 'depot', amount: 10000, day: d[d.length - 30], note: null, created_at: iso(t0 - 86400000) }],
    vigie_fills: [{ id: 'f1', user_id: U, order_id: 'o-done', symbol: 'MC.PA', side: 'achat', qty: 5, price: 620, fees: 3, day: d[d.length - 20], created_at: iso(t0), currency: 'EUR', fx: 1 }],
    vigie_orders: [buy, world, sell, done],
    vigie_order_versions: [ver(buy, 'achat', 7, 'USD', 140.42), { ...ver(world, 'achat', 20, 'GBP', 30.1), payload: { ...ver(world, 'achat', 20, 'GBP', 30.1).payload, name: 'Bunzl plc', exchange: 'LSE' } }, ver(sell, 'vente', 5, 'EUR', 598.2), ver(done, 'achat', 5, 'EUR', 620)],
    vigie_approvals: [], vigie_audit: [{ id: 1, user_id: U, at: iso(Date.now() - 600e3), actor: 'système:analyse', action: 'opportunite_achat', order_id: 'o-buy', details: { score: 82 } }],
    vigie_instruments: [{ symbol: 'MC.PA', name: 'LVMH', currency: 'EUR', exchange: 'Paris', region: 'fr', quote: mc, quote_at: iso(Date.now()) }],
    vigie_opportunities: [{ symbol: 'NVDA', score: 82, region: 'us', analysis: { signaux: sig }, quote: nvda, updated_at: iso(Date.now()) }, { symbol: 'AAPL', score: 71, region: 'us', analysis: { signaux: sig.slice(1) }, quote: aapl, updated_at: iso(Date.now()) }],
    vigie_scans: [{ id: 1, at: iso(Date.now() - 120e3), forced: false, universe: 2800, candidates: 45, opportunities: 8, proposals: 1, exits: 1, duration_ms: 14200, errors: [], regime: { us: { state: 'favorable', reasons: ['S&P 500 au-dessus de sa MM200', 'VIX à 14 (calme)'], exposure: 1 }, eu: { state: 'neutre', reasons: ['Euro Stoxx 50 sous sa MM200'], exposure: 0.7 } } }],
    vigie_series: [{ symbol: 'NVDA', bars: pack(90), fetched_on: d.at(-1) }, { symbol: 'MC.PA', bars: pack(560), fetched_on: d.at(-1) }],
    __quotes: { 'BNZL.L': quote('BNZL.L', 'Bunzl plc', 30, 'GBP'), NVDA: nvda, 'MC.PA': mc, AAPL: aapl, '^GSPC': quote('^GSPC', 'S&P 500', 6800), '^NDX': quote('^NDX', 'Nasdaq 100', 25000), '^STOXX50E': quote('^STOXX50E', 'Euro Stoxx 50', 5600, 'EUR'), '^VIX': quote('^VIX', 'VIX', 14) },
  };
}

/** Fausse Edge Function : effets visibles des actions principales (aucune règle complète). */
export function vigieFunction(b, db) {
  db.vigieCalls = [...(db.vigieCalls || []), b.action];
  const o = (id) => db.vigie_orders.find((x) => x.id === id);
  const ver = (id) => db.vigie_order_versions.find((v) => v.order_id === id);
  switch (b.action) {
    case 'etat': return { ok: true, dernierBalayage: db.vigie_scans[0] };
    case 'cours': return { cours: (b.symbols || []).map((s) => db.__quotes[s]).filter(Boolean).map((q) => ({ ...q, price: q.price * 1.001 })), fx: { EUR: 1, USD: 0.92 }, at: iso(Date.now()) };
    case 'analyser': return { universe: 2800, opportunities: 8, proposals: 0, exits: 0 };
    case 'valider': {
      const x = o(b.id); if (!x || x.status !== 'propose') return { __status: 409, error: 'Proposition déjà traitée', code: 'RACE' };
      const p = ver(b.id).payload;
      db.vigie_fills.push({ id: 'f' + (db.vigie_fills.length + 1), user_id: U, order_id: x.id, symbol: p.symbol, side: p.side, qty: b.qty, price: b.price, fees: b.fees, day: b.day, created_at: iso(Date.now()), currency: p.currency, fx: p.fx });
      Object.assign(x, { status: 'execute', filled_qty: b.qty, avg_fill_price: b.price, fees: b.fees, status_reason: p.side === 'achat' ? 'Achat validé par vous' : 'Vente validée par vous', updated_at: iso(Date.now()) });
      return { id: x.id, status: 'execute', warnings: [] };
    }
    case 'rejeter': { const x = o(b.id); x.status = 'refuse'; x.updated_at = iso(Date.now()); return { id: x.id, status: 'refuse' }; }
    case 'saisie': {
      if (b.symbol !== 'AAPL') return { __status: 400, error: `Symbole « ${b.symbol} » introuvable`, code: 'SYMBOL' };
      const id = 'o-s' + db.vigie_orders.length;
      db.vigie_orders.push({ id, user_id: U, status: 'execute', version: 1, origin: 'saisie', symbol: 'AAPL', filled_qty: b.qty, avg_fill_price: b.price, fees: b.fees, status_reason: 'Saisie directe', created_at: iso(Date.now()), updated_at: iso(Date.now()), reasons: {}, analysis: { kind: b.side }, expires_at: iso(Date.now()) });
      db.vigie_order_versions.push({ order_id: id, user_id: U, version: 1, hash: 'h', payload: { symbol: 'AAPL', name: 'Apple Inc.', currency: 'USD', side: b.side, qty: b.qty, fx: 0.92 } });
      db.vigie_fills.push({ id: 'f' + (db.vigie_fills.length + 1), user_id: U, order_id: id, symbol: 'AAPL', side: b.side, qty: b.qty, price: b.price, fees: b.fees, day: b.day, created_at: iso(Date.now()), currency: 'USD', fx: 0.92 });
      return { id, status: 'execute', name: 'Apple Inc.', currency: 'USD' };
    }
    case 'versement': db.vigie_cash.push({ id: 'c' + (db.vigie_cash.length + 1), user_id: U, type: b.type, amount: b.amount, day: b.day, note: null, created_at: iso(Date.now()) }); return { ok: true };
    default: return { ok: true };
  }
}
