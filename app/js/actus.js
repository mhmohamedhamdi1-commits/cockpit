// Briefing d'actualités : flux RSS / Atom publics (titres + liens uniquement), cours de marché, personnalisation et
// composition de la notification du matin. Module PUR (aucun DOM, aucun DOMParser) : utilisé par l'application
// (écran « Actualités ») ET par l'Edge Function `rappels` (Deno) — il ne dépend que de fetch() quand on collecte.
import { portfolio } from './core.js';

// ───────────────────────────── Catégories ─────────────────────────────
export const CATEGORIES = [
  { id: 'politique', label: 'Politique', short: 'Politique', mark: '🏛', weight: 1.0 },
  { id: 'sport', label: 'Sport', short: 'Sport', mark: '⚽', weight: 0.9 },
  { id: 'finance', label: 'Économie & finance', short: 'Finance', mark: '💶', weight: 1.25 },
  { id: 'immobilier', label: 'Immobilier', short: 'Immobilier', mark: '🏠', weight: 1.1 },
  { id: 'fiscalite', label: 'Fiscalité & entreprise', short: 'Fiscalité', mark: '🧾', weight: 1.2 },
  { id: 'maroc', label: 'Maroc', short: 'Maroc', mark: '🇲🇦', weight: 1.0 },
  { id: 'tech', label: 'Tech & IA', short: 'Tech', mark: '🤖', weight: 0.9 },
];
export const CAT_BY_ID = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
export const ALL_CATEGORY_IDS = CATEGORIES.map((c) => c.id);

// ───────────────────────────── Flux (tous vérifiés avec curl le 2026-11-28) ─────────────────────────────
// Plusieurs sources par catégorie : un flux en panne n'empêche rien. `max` = nombre d'articles retenus par flux.
// Non retenus (HTTP 403 / 404 le 2026-11-28) : Les Echos, L'Équipe, Médias24, Le360, Capital, Boursorama, LCI, BFM Sport/Bourse/Immo.
const F = (id, source, categorie, url, max = 15) => ({ id, source, categorie, url, max });
export const FEEDS = [
  // Politique (France, Europe, international)
  F('lemonde_pol', 'Le Monde', 'politique', 'https://www.lemonde.fr/politique/rss_full.xml'),
  F('franceinfo_pol', 'franceinfo', 'politique', 'https://www.francetvinfo.fr/politique.rss'),
  F('figaro_pol', 'Le Figaro', 'politique', 'https://www.lefigaro.fr/rss/figaro_politique.xml'),
  F('bfm_pol', 'BFM', 'politique', 'https://www.bfmtv.com/rss/politique/'),
  F('lemonde_europe', 'Le Monde', 'politique', 'https://www.lemonde.fr/europe/rss_full.xml', 8),
  F('figaro_inter', 'Le Figaro', 'politique', 'https://www.lefigaro.fr/rss/figaro_international.xml', 8),
  F('franceinfo_monde', 'franceinfo', 'politique', 'https://www.francetvinfo.fr/monde.rss', 8),
  // Sport (football d'abord, puis F1 / tennis / général)
  F('rmc_foot', 'RMC Sport', 'sport', 'https://rmcsport.bfmtv.com/rss/football/'),
  F('lemonde_foot', 'Le Monde', 'sport', 'https://www.lemonde.fr/football/rss_full.xml', 8),
  F('figaro_foot', 'Le Figaro', 'sport', 'https://www.lefigaro.fr/rss/figaro_football.xml', 10),
  F('franceinfo_foot', 'franceinfo', 'sport', 'https://www.francetvinfo.fr/sports/foot.rss', 10),
  F('franceinfo_sport', 'franceinfo', 'sport', 'https://www.francetvinfo.fr/sports.rss', 10),
  F('figaro_sport', 'Le Figaro', 'sport', 'https://www.lefigaro.fr/rss/figaro_sport.xml', 8),
  F('rmc_f1', 'RMC Sport', 'sport', 'https://rmcsport.bfmtv.com/rss/f1/', 6),
  F('rmc_tennis', 'RMC Sport', 'sport', 'https://rmcsport.bfmtv.com/rss/tennis/', 6),
  // Économie, marchés, entreprises, luxe
  F('lemonde_eco', 'Le Monde', 'finance', 'https://www.lemonde.fr/economie/rss_full.xml'),
  F('figaro_eco', 'Le Figaro', 'finance', 'https://www.lefigaro.fr/rss/figaro_economie.xml'),
  F('figaro_flash', 'Le Figaro', 'finance', 'https://www.lefigaro.fr/rss/figaro_flash-eco.xml'),
  F('figaro_societes', 'Le Figaro', 'finance', 'https://www.lefigaro.fr/rss/figaro_societes.xml'),
  F('lemonde_entreprises', 'Le Monde', 'finance', 'https://www.lemonde.fr/entreprises/rss_full.xml'),
  F('franceinfo_eco', 'franceinfo', 'finance', 'https://www.francetvinfo.fr/economie.rss'),
  F('bfm_eco', 'BFM Business', 'finance', 'https://www.bfmtv.com/rss/economie/'),
  F('bfm_entreprises', 'BFM Business', 'finance', 'https://www.bfmtv.com/rss/economie/entreprises/'),
  F('abcbourse', 'ABC Bourse', 'finance', 'https://www.abcbourse.com/rss/displaynewsrss'),
  F('tribune_bourse', 'La Tribune', 'finance', 'https://www.latribune.fr/rss/rubriques/bourse.html', 10),
  // Immobilier
  F('figaro_immo', 'Le Figaro', 'immobilier', 'https://www.lefigaro.fr/rss/figaro_immobilier.xml'),
  F('lemonde_immo', 'Le Monde', 'immobilier', 'https://www.lemonde.fr/immobilier/rss_full.xml'),
  F('franceinfo_immo', 'franceinfo', 'immobilier', 'https://www.francetvinfo.fr/economie/immobilier.rss'),
  // Fiscalité, argent, entreprise
  F('figaro_impots', 'Le Figaro', 'fiscalite', 'https://www.lefigaro.fr/rss/figaro_impots.xml'),
  F('franceinfo_impots', 'franceinfo', 'fiscalite', 'https://www.francetvinfo.fr/economie/impots.rss'),
  F('lerevenu', 'Le Revenu', 'fiscalite', 'https://www.lerevenu.com/rss.xml', 20),
  F('lemonde_argent', 'Le Monde', 'fiscalite', 'https://www.lemonde.fr/argent/rss_full.xml'),
  // Maroc
  F('hespress', 'Hespress FR', 'maroc', 'https://fr.hespress.com/feed'),
  F('hespress_eco', 'Hespress FR', 'maroc', 'https://fr.hespress.com/category/economie/feed'),
  F('leseco', 'LesEco.ma', 'maroc', 'https://leseco.ma/feed/', 15),
  F('telquel', 'TelQuel', 'maroc', 'https://telquel.ma/feed', 15),
  F('challenge_ma', 'Challenge.ma', 'maroc', 'https://www.challenge.ma/feed/'),
  F('yabiladi', 'Yabiladi', 'maroc', 'https://www.yabiladi.com/rss/maroc.xml'),
  F('lavieeco', 'La Vie éco', 'maroc', 'https://www.lavieeco.com/feed/'),
  F('lemonde_maroc', 'Le Monde', 'maroc', 'https://www.lemonde.fr/maroc/rss_full.xml', 8),
  // Tech & IA
  F('numerama', 'Numerama', 'tech', 'https://www.numerama.com/feed/'),
  F('lemonde_pixels', 'Le Monde', 'tech', 'https://www.lemonde.fr/pixels/rss_full.xml', 10),
  F('franceinfo_tech', 'franceinfo', 'tech', 'https://www.francetvinfo.fr/internet.rss', 10),
  F('bfm_tech', 'BFM Tech', 'tech', 'https://www.bfmtv.com/rss/tech/'),
  F('siecle_digital', 'Siècle Digital', 'tech', 'https://siecledigital.fr/feed/', 10),
  // Startups et levées de fonds (onglet Recommandations → Startups)
  F('maddyness', 'Maddyness', 'tech', 'https://www.maddyness.com/feed/', 12),
  F('frenchweb', 'FrenchWeb', 'tech', 'https://www.frenchweb.fr/feed', 10),
  F('eustartups', 'EU-Startups', 'tech', 'https://www.eu-startups.com/feed/', 8),
];

// ───────────────────────────── Marchés (API Yahoo, comme la fonction `bourse`) ─────────────────────────────
export const MARCHES = [
  { code: '^FCHI', label: 'CAC 40', type: 'indice' },
  { code: '^GSPC', label: 'S&P 500', type: 'indice' },
  { code: '^IXIC', label: 'Nasdaq', type: 'indice' },
  { code: 'EURMAD=X', label: 'EUR/MAD', type: 'change', devise: 'MAD' },
  { code: 'EURUSD=X', label: 'EUR/USD', type: 'change', devise: 'USD' },
];

// ───────────────────────────── Texte ─────────────────────────────
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', ndash: '–', mdash: '—', euro: '€', eacute: 'é', egrave: 'è', agrave: 'à', ecirc: 'ê', ccedil: 'ç', icirc: 'î', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', acirc: 'â' };
export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
    const k = e.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED, k) ? NAMED[k] : m;
  });
}
const unCdata = (s) => String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
const stripTags = (s) => s.replace(/<[^>]*>/g, ' ');
const squash = (s) => s.replace(/[\s\u00a0\u200b]+/g, ' ').trim();
// Texte brut d'un contenu de balise : CDATA, entités (parfois doublement encodées), HTML retiré
export function plainText(raw) {
  let t = decodeEntities(unCdata(raw));
  if (/&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(t)) t = decodeEntities(t);
  return squash(stripTags(t));
}
// Titre : sans HTML, sans « - Le Monde » final, borné
const SUFFIX = /\s+[-–—|]\s+(Le Monde|Le Figaro|franceinfo|BFM(?:TV| Business| Tech)?|RMC Sport|Hespress[^|]*|LesEco\.ma|TelQuel|Yabiladi|Challenge\.ma|La Vie éco|Numerama|Le Revenu|ABC ?Bourse|La Tribune|Siècle Digital)\s*$/i;
export function cleanTitle(t) {
  let s = plainText(t).replace(SUFFIX, '');
  s = s.replace(/^\s*(\[?(?:direct|en direct|live|vidéo|video|diaporama|podcast)\]?)\s*[:\-–]\s*/i, (m, a) => (/direct|live/i.test(a) ? 'En direct : ' : ''));
  s = s.replace(/^(DIRECT|LIVE)\.\s*/i, 'En direct : ');
  return s.length > 200 ? s.slice(0, 197).replace(/\s+\S*$/, '') + '…' : s;
}
export function shortText(t, max = 200) {
  const s = plainText(t);
  return s.length > max ? s.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : s;
}
export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/[^a-z0-9]+/g, ' ').trim();

// ───────────────────────────── Analyse RSS 2.0 / Atom (expressions régulières) ─────────────────────────────
function tagOf(block, name) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? m[1] : '';
}
function linkOf(block) {
  // Atom : <link rel="alternate" href="…"/> ; RSS : <link>…</link> (certains flux en mettent deux : on prend le premier non vide)
  const atoms = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => m[1]).filter((a) => /href\s*=/.test(a));
  const alt = atoms.find((a) => !/rel\s*=\s*["'](?!alternate)/i.test(a));
  if (alt) { const h = alt.match(/href\s*=\s*["']([^"']+)["']/i); if (h) return decodeEntities(h[1]).trim(); }
  for (const m of block.matchAll(/<link(?:\s[^>]*)?>([\s\S]*?)<\/link>/gi)) { const u = squash(decodeEntities(unCdata(m[1]))); if (/^https?:\/\//i.test(u)) return u; }
  const g = block.match(/<guid[^>]*isPermaLink\s*=\s*["']?true["']?[^>]*>([\s\S]*?)<\/guid>/i) || block.match(/<guid(?:\s[^>]*)?>\s*(https?:\/\/[\s\S]*?)<\/guid>/i);
  return g ? squash(decodeEntities(unCdata(g[1]))) : '';
}
export function cleanLink(u) {
  try {
    const x = new URL(u);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|xtor|at_|ref$|rss)/i.test(k)) x.searchParams.delete(k);
    x.hash = '';
    return x.toString().replace(/\?$/, '');
  } catch { return ''; }
}
export function parseDateLoose(s) {
  if (!s) return null;
  const t = Date.parse(plainText(s));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
// → [{ titre, lien, resume, publie (ISO), source, categorie }]
export function parseFeed(xml, { source = '', categorie = '', max = 30, now = Date.now() } = {}) {
  const text = String(xml ?? '');
  const blocks = text.match(/<item[\s>][\s\S]*?<\/item>/gi) || text.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  const out = [];
  for (const b of blocks) {
    const titre = cleanTitle(tagOf(b, 'title'));
    const lien = cleanLink(linkOf(b));
    if (!titre || !lien) continue;
    if (/_DN-\d+/.test(lien)) continue;   // BFM / RMC : pages « dossier » (une équipe, un joueur…), pas des articles
    const publie = parseDateLoose(tagOf(b, 'pubDate') || tagOf(b, 'dc:date') || tagOf(b, 'published') || tagOf(b, 'updated')) || new Date(now).toISOString();
    const resume = shortText(tagOf(b, 'description') || tagOf(b, 'summary') || '', 200);
    out.push({ titre, lien, resume: resume === titre ? '' : resume, publie, source, categorie });
    if (out.length >= max) break;
  }
  return out;
}

// ───────────────────────────── Déduplication ─────────────────────────────
const linkKey = (u) => { try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname).toLowerCase().replace(/\/$/, ''); } catch { return u; } };
const words = (t) => new Set(norm(t).split(' ').filter((w) => w.length >= 4));
function similar(a, b) {
  if (!a.size || !b.size) return false;
  let i = 0; for (const w of a) if (b.has(w)) i++;
  return i / (a.size + b.size - i) >= 0.6 || (i >= 4 && i / Math.min(a.size, b.size) >= 0.85);   // même histoire racontée par deux médias
}
// Garde le premier de chaque couple (même lien, ou titres quasi identiques) : trier avant par priorité si besoin
export function dedupe(items) {
  const seenLinks = new Set(), kept = [], sets = [];
  for (const it of items) {
    const k = linkKey(it.lien);
    if (seenLinks.has(k)) continue;
    const w = words(it.titre);
    if (kept.some((x, i) => (x.categorie === it.categorie || true) && similar(sets[i], w))) continue;
    seenLinks.add(k); kept.push(it); sets.push(w);
  }
  return kept;
}

// ───────────────────────────── Collecte réseau (Deno / Node / navigateur : fetch global) ─────────────────────────────
const UA = 'Mozilla/5.0 (compatible; Cockpit/1.0; +https://cockpit-finances.pages.dev)';
export async function fetchText(url, { timeoutMs = 8000, fetchImpl = globalThis.fetch } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json, */*' }, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally { clearTimeout(timer); }
}
// Collecte tous les flux (concurrence limitée) : { items (dédupliqués), report: [{ id, source, categorie, ok, n, error, ms }] }
export async function collectFeeds(feeds = FEEDS, { timeoutMs = 8000, concurrency = 8, fetchImpl, maxAgeDays = 7, now = Date.now(), log = () => {} } = {}) {
  const report = new Array(feeds.length), results = new Array(feeds.length);
  let next = 0;
  const worker = async () => {
    while (next < feeds.length) {
      const i = next++, f = feeds[i], t0 = Date.now();
      try {
        const xml = await fetchText(f.url, { timeoutMs, fetchImpl });
        const items = parseFeed(xml, { source: f.source, categorie: f.categorie, max: f.max || 15, now });
        if (!items.length) throw new Error('aucun article lisible');
        results[i] = items;
        report[i] = { id: f.id, source: f.source, categorie: f.categorie, ok: true, n: items.length, ms: Date.now() - t0 };
      } catch (e) {
        results[i] = [];
        report[i] = { id: f.id, source: f.source, categorie: f.categorie, ok: false, n: 0, error: String((e && e.message) || e).slice(0, 120), ms: Date.now() - t0 };
        log(`flux ${f.id} : ${report[i].error}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, feeds.length) }, worker));
  const cutoff = now - maxAgeDays * 864e5;
  const items = dedupe(results.flat().filter((x) => Date.parse(x.publie) >= cutoff && Date.parse(x.publie) <= now + 36e5).sort((a, b) => (a.publie < b.publie ? 1 : -1)));
  return { items, report };
}
// Cours des indices / devises : { code, label, prix, veille, devise, maj }
export async function collectMarches(marches = MARCHES, { fetchImpl, timeoutMs = 8000 } = {}) {
  const out = [], errors = [];
  await Promise.all(marches.map(async (m) => {
    for (const host of ['query1', 'query2']) {
      try {
        const txt = await fetchText(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(m.code)}?range=5d&interval=1d`, { fetchImpl, timeoutMs });
        const meta = JSON.parse(txt).chart.result[0].meta;
        if (!(meta.regularMarketPrice > 0)) continue;
        out.push({ code: m.code, label: m.label, prix: meta.regularMarketPrice, veille: meta.chartPreviousClose || meta.previousClose || null, devise: (meta.currency || m.devise || '').toUpperCase(), maj: new Date().toISOString() });
        return;
      } catch (e) { if (host === 'query2') errors.push(`${m.code} : ${(e && e.message) || e}`); }
    }
  }));
  return { marches: MARCHES.map((m) => out.find((x) => x.code === m.code)).filter(Boolean), errors };
}

// ───────────────────────────── Personnalisation ─────────────────────────────
export const DEFAULT_INTERETS = 'LVMH, luxe, Maroc, immobilier, micro-entreprise, URSSAF, impôt sur le revenu, loi de finances, CAC 40, intelligence artificielle, football';
const ALIASES = {
  luxe: ['lvmh', 'kering', 'hermes', 'dior', 'louis vuitton', 'givenchy', 'richemont', 'chanel'],
  lvmh: ['louis vuitton', 'dior', 'givenchy', 'arnault', 'moet hennessy', 'sephora'],
  maroc: ['marocain', 'marocaine', 'marocains', 'casablanca', 'rabat', 'tanger', 'marrakech', 'dirham', 'mre'],
  immobilier: ['loyer', 'loyers', 'pret immobilier', 'credit immobilier', 'taux de credit', 'dpe', 'logement'],
  'micro entreprise': ['auto entrepreneur', 'autoentrepreneur', 'micro entrepreneur', 'freelance', 'independant'],
  urssaf: ['cotisations sociales', 'cotisation', 'micro social'],
  'impot sur le revenu': ['impots', 'declaration de revenus', 'prelevement a la source', 'bareme', 'quotient familial', 'flat tax', 'pfu'],
  'loi de finances': ['plf', 'projet de loi de finances', 'budget 2027', 'budget de l etat'],
  'cac 40': ['cac', 'bourse de paris'],
  'intelligence artificielle': ['ia', 'openai', 'chatgpt', 'anthropic', 'claude', 'gemini', 'nvidia', 'mistral'],
  football: ['ligue 1', 'ligue des champions', 'psg', 'equipe de france', 'les bleus', 'coupe du monde', 'mondial 2026', 'premier league', 'liga'],
};
const TITLE_ALIASES = {
  alphabet: ['google', 'youtube', 'waymo', 'gemini', 'deepmind'], anthropic: ['claude'], apple: ['iphone', 'tim cook'], microsoft: ['azure', 'copilot'],
  nvidia: [], amazon: ['aws'], tesla: ['elon musk'], airbus: [], lvmh: ['louis vuitton', 'dior', 'givenchy', 'arnault'], meta: ['facebook', 'instagram'],
};
const LEGAL = new Set(['inc', 'corp', 'corporation', 'se', 'sa', 'plc', 'ltd', 'pbc', 'nv', 'ag', 'co', 'company', 'holding', 'holdings', 'group', 'groupe', 'class', 'cl', 'adr', 'the', 'de', 'ucits', 'etf', 'acc', 'dist', 'eur', 'usd', 'swap']);
const GENERIC_NAMES = new Set(['micro entreprise', 'entreprise', 'ma societe', 'societe', 'mon entreprise', 'projet', 'amal 1', 'immeuble']);
export const parseInterests = (s) => String(s || '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

// Mots-clés tirés des données de l'utilisateur (+ ses centres d'intérêt) : [{ kw, label, kind, weight }]
//   kind : portefeuille | client | entreprise | immo | interet ; label = ce qui sera affiché comme raison
export function keywordsFromData(data = {}, interets = DEFAULT_INTERETS) {
  const out = [], seen = new Set();
  const add = (kw, label, kind, weight) => { const k = norm(kw); if (k.length < 2 || seen.has(k + '|' + label)) return; seen.add(k + '|' + label); out.push({ kw: k, label, kind, weight }); };
  // portefeuille : un mot-clé par titre (nom nettoyé) + alias connus ; les ETF sont rattachés à leur indice
  for (const n of [...new Set((data.ordres || []).map((o) => o.nom).filter(Boolean))]) {
    const t = norm(n), etf = t.match(/msci world|msci|s p 500|nasdaq 100|cac 40|stoxx 600|ftse/);
    if (etf) { add(etf[0] === 's p 500' ? 'S&P 500' : etf[0], `ton ETF ${n.split(/[ -]/).slice(0, 3).join(' ')}`, 'portefeuille', 2.5); continue; }
    const core = t.split(' ').filter((w) => !LEGAL.has(w) && w.length >= 3).slice(0, 2).join(' ');
    if (!core) continue;
    const label = `ton titre ${n.replace(/,.*$/, '').replace(/\b(Inc|Corp|SE|SA|PLC|Ltd|PBC)\.?$/i, '').trim()}`;
    add(core, label, 'portefeuille', 3);
    const first = core.split(' ')[0];
    for (const a of TITLE_ALIASES[first] || []) add(a, label, 'portefeuille', 2.5);
  }
  // clients et entreprises
  const ents = (data.projets || []).filter((p) => p.type === 'Entreprise');
  for (const c of data.clients || []) for (const part of String(c.nom || '').split(/[()/,&]+/)) { const w = part.trim(); if (norm(w).length >= 4 && !GENERIC_NAMES.has(norm(w))) add(w, `ton client ${w}`, 'client', 3); }
  for (const p of ents) { if (!GENERIC_NAMES.has(norm(p.nom))) add(p.nom, `ton entreprise ${p.nom}`, 'entreprise', 3); }
  if (ents.length) for (const k of ['urssaf', 'micro entrepreneur', 'auto entrepreneur', 'facturation electronique', 'cfe', 'tva', 'plafond micro', 'sasu', 'eurl']) add(k, 'ton entreprise', 'entreprise', 2);
  // immobilier
  const immo = (data.projets || []).filter((p) => (p.type || 'Immobilier') === 'Immobilier');
  if (immo.some((p) => p.devise === 'MAD')) for (const k of ['immobilier maroc', 'marche immobilier marocain', 'dirham', 'maroc immobilier']) add(k, 'ton immeuble au Maroc', 'immo', 2.5);
  else if (immo.length) for (const k of ['immobilier', 'loyers', 'credit immobilier']) add(k, 'ton projet immobilier', 'immo', 2);
  // centres d'intérêt libres (+ alias)
  for (const i of parseInterests(interets)) {
    add(i, i, 'interet', 2);
    for (const a of ALIASES[norm(i)] || []) add(a, i, 'interet', 1.6);
  }
  return out;
}
const inText = (text, kw) => text.includes(` ${kw} `) || text.includes(` ${kw}s `);
export function matchKeywords(item, keywords) {
  const text = ` ${norm(`${item.titre} ${item.resume || ''}`)} `;
  const hits = new Map();
  for (const k of keywords) if (inText(text, k.kw)) { const cur = hits.get(k.label); if (!cur || k.weight > cur.weight) hits.set(k.label, { label: k.label, kind: k.kind, weight: k.weight }); }
  return [...hits.values()].sort((a, b) => b.weight - a.weight);
}
// Score : (poids de la catégorie + bonus des mots-clés) × fraîcheur (demi-vie 20 h). Retourne { score, reasons: [label…] }
export function scoreItem(item, keywords, now = Date.now()) {
  const ageH = Math.max(0, (now - Date.parse(item.publie)) / 36e5);
  const fresh = Math.max(0.12, Math.pow(0.5, ageH / 20));
  const hits = matchKeywords(item, keywords);
  const boost = Math.min(6, hits.slice(0, 3).reduce((s, h) => s + h.weight, 0));
  const base = (CAT_BY_ID[item.categorie] || { weight: 1 }).weight;
  return { score: Math.round((base + boost) * fresh * 1000) / 1000, reasons: hits.slice(0, 2).map((h) => h.label), boost };
}
export function rank(items, keywords, now = Date.now(), categories = null) {
  const allowed = categories && categories.length ? new Set(categories) : null;
  return items.filter((i) => !allowed || allowed.has(i.categorie)).map((i) => ({ ...i, ...scoreItem(i, keywords, now) })).sort((a, b) => b.score - a.score);
}
// « Pour toi » : d'abord les articles liés à tes données (au plus 2 par catégorie, 3 en finance), puis un complément équilibré
export function forYou(items, keywords, { n = 8, now = Date.now(), categories = null } = {}) {
  const ranked = rank(items, keywords, now, categories);
  const per = {}, out = [], used = new Set();
  const take = (it) => { out.push(it); used.add(it.lien); per[it.categorie] = (per[it.categorie] || 0) + 1; };
  for (const it of ranked) { if (out.length >= n) break; if (it.reasons.length && (per[it.categorie] || 0) < (it.categorie === 'finance' ? 3 : 2)) take(it); }
  for (const it of ranked) { if (out.length >= n) break; if (!used.has(it.lien) && !(per[it.categorie] || 0)) take(it); }
  return out.sort((a, b) => b.score - a.score);
}

// ───────────────────────────── Marchés et portefeuille ─────────────────────────────
const nfPct = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nfFx = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pctSigned = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nfPct.format(Math.abs(v * 100))}\u00a0%`.replace(/\u202f/g, '\u00a0');
export function marketVar(m) { return m.veille > 0 ? m.prix / m.veille - 1 : null; }
export function formatMarche(m) {
  const meta = MARCHES.find((x) => x.code === m.code) || {};
  if (meta.type === 'change') return `${m.label} ${nfFx.format(m.prix)}`;
  const v = marketVar(m);
  return v == null ? m.label : `${m.label} ${pctSigned(v)}`;
}
// Variation du portefeuille sur la journée : cours = { SYMBOLE: { prix, veille, devise } } ; fxOf(devise) = taux vers EUR
export function portfolioDay(ordres, cours, fxOf = (d) => (d === 'EUR' ? 1 : null)) {
  if (!ordres || !ordres.length) return null;
  const now = {}, before = {};
  for (const [s, c] of Object.entries(cours || {})) { if (c && c.prix > 0) { now[s] = { prix: Number(c.prix), devise: c.devise }; before[s] = { prix: Number(c.veille || c.prix), devise: c.devise }; } }
  const a = portfolio(ordres, now, fxOf), b = portfolio(ordres, before, fxOf);
  const open = a.open.filter((p) => p.value != null);
  if (!open.length || !(b.total.value > 0)) return null;
  const delta = a.total.value - b.total.value;
  const movers = a.open.map((p) => { const c = cours && cours[p.symbole]; return c && c.veille > 0 ? { nom: p.nom, pct: c.prix / c.veille - 1, value: p.value || 0 } : null; }).filter(Boolean).sort((x, y) => Math.abs(y.pct * y.value) - Math.abs(x.pct * x.value));
  return { value: a.total.value, delta, pct: delta / b.total.value, top: movers[0] || null };
}

// ───────────────────────────── Notification du matin ─────────────────────────────
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const dateLong = (iso) => { const d = new Date(iso + 'T12:00:00Z'); return `${JOURS[d.getUTCDay()]} ${d.getUTCDate()} ${MOIS[d.getUTCMonth()]}`; };
function cut(t, max) {
  const s = squash(t);
  if (s.length <= max) return s;
  return s.slice(0, Math.max(10, max - 1)).replace(/[\s,;:.\-–—(]+\S*$/, '').replace(/[\s,;:.\-–—(]+$/, '') + '…';
}
// → { title, body, lines, picks } ; body ≤ maxLen caractères (limite pratique des notifications push ≈ 240)
export function composeBriefing({ marches = [], pfDay = null, items = [], keywords = [], categories = null, today = '', now = Date.now(), maxLen = 240 } = {}) {
  const allowed = categories && categories.length ? new Set(categories) : new Set(ALL_CATEGORY_IDS);
  const ranked = rank(items, keywords, now).filter((i) => allowed.has(i.categorie));
  const best = (...cats) => ranked.find((i) => cats.includes(i.categorie) && !used.has(i.lien));
  const used = new Set();
  const picks = [];
  const pick = (it, mark) => { if (!it) return; used.add(it.lien); picks.push({ ...it, mark }); };
  // 1 politique, 1 sport, puis 1 (ou 2) parmi finance / immobilier / fiscalité / Maroc / tech, en priorité les articles liés à ses données
  if (allowed.has('politique')) pick(best('politique'), CAT_BY_ID.politique.mark);
  if (allowed.has('sport')) pick(best('sport'), CAT_BY_ID.sport.mark);
  const rest = ['finance', 'immobilier', 'fiscalite', 'maroc', 'tech'].filter((c) => allowed.has(c));
  const first = ranked.find((i) => rest.includes(i.categorie) && !used.has(i.lien));
  if (first) { pick(first, CAT_BY_ID[first.categorie].mark); }
  const second = ranked.find((i) => rest.includes(i.categorie) && i.categorie !== (first && first.categorie) && !used.has(i.lien) && (i.reasons.length || !first));
  if (second) pick(second, CAT_BY_ID[second.categorie].mark);
  // ligne marchés
  const mk = [];
  for (const code of ['^FCHI', '^GSPC', 'EURMAD=X']) { const m = marches.find((x) => x.code === code); if (m) mk.push(formatMarche(m)); }
  if (pfDay) mk.push(`Portefeuille ${pctSigned(pfDay.pct)}`);
  const marketLine = mk.length ? `📈 ${mk.join(' · ')}` : '';
  // budget de caractères : on part des titres entiers, puis on raccourcit toujours le plus long jusqu'à tenir dans maxLen
  let list = picks.slice();
  const assemble = (texts) => [marketLine, ...texts.map((t, i) => `${list[i].mark} ${t}`)].filter(Boolean).join('\n');
  let texts = list.map((p) => squash(p.titre));
  const shrink = () => {
    let guard = 400;
    while (assemble(texts).length > maxLen && guard--) {
      let k = 0; texts.forEach((t, i) => { if (t.length > texts[k].length) k = i; });
      if (texts[k].length <= 28) return false;
      texts[k] = cut(texts[k], Math.max(24, texts[k].length - 6));
    }
    return assemble(texts).length <= maxLen;
  };
  // 4 titres seulement si chacun reste lisible (≥ 42 caractères) ; sinon 3, puis 2
  const tooShort = () => list.length > 3 && Math.min(...texts.map((t) => t.length)) < 42;
  while ((!shrink() || tooShort()) && list.length > 2) { list = list.slice(0, -1); texts = list.map((p) => squash(p.titre)); shrink(); }
  let body = assemble(texts);
  if (body.length > maxLen) body = body.slice(0, maxLen - 1).replace(/\s+\S*$/, '') + '…';
  const lines = body.split('\n');
  const why = picks.filter((p) => p.reasons && p.reasons.length).map((p) => p.reasons[0]);
  return { title: `Briefing du matin${today ? ' · ' + dateLong(today) : ''}`, body, lines, picks: list, why };
}

// Temps relatif court pour l'écran : « il y a 12 min », « il y a 3 h », « hier »
export function ago(iso, now = Date.now()) {
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (!(m >= 0)) return 'à l’instant';
  if (m < 1) return 'à l’instant';
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? 'hier' : `il y a ${d} j`;
}
