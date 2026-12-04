// Briefing d'actualités : analyse RSS/Atom, nettoyage, déduplication, personnalisation, notification du matin, collecte robuste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, decodeEntities, plainText, cleanTitle, cleanLink, dedupe, keywordsFromData, matchKeywords, scoreItem, rank, forYou, composeBriefing,
  collectFeeds, collectMarches, portfolioDay, formatMarche, pctSigned, ago, dateLong, FEEDS, MARCHES, CATEGORIES, CAT_BY_ID, DEFAULT_INTERETS, parseInterests, norm } from '../app/js/actus.js';

const NOW = Date.parse('2026-11-29T07:00:00Z');
const H = (h) => new Date(NOW - h * 36e5).toUTCString();

const LEMONDE = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Politique</title>
<item><title><![CDATA[Budget 2027 : le Sénat adopte la loi de finances - Le Monde]]></title><link>https://www.lemonde.fr/politique/article/2026/11/29/budget.html?utm_source=rss&amp;xtor=RSS-3208</link><description><![CDATA[Le texte repart à l’Assemblée. <img src="x.jpg"/>]]></description><pubDate>${H(2)}</pubDate></item>
<item><title>Sans lien</title><description>x</description></item>
<item><link>https://example.org/sans-titre</link></item>
</channel></rss>`;
const FIGARO = `<rss version="2.0"><channel><item><title>L&#039;euro baisse face au dollar&#160;: ce qu&#039;il faut savoir</title><link>https://www.lefigaro.fr/conjoncture/euro</link><description>&lt;p&gt;La monnaie unique recule&amp;nbsp;de 0,3&amp;nbsp;%.&lt;/p&gt;</description><pubDate>Sun, 29 Nov 2026 05:30:00 +0100</pubDate></item></channel></rss>`;
const FRANCEINFO = `<rss version="2.0"><channel><item><title>Enarque, pianiste, strat&#xE8;ge... Qui est cet homme&#xA0;?</title><link>https://www.francetvinfo.fr/politique/x.html</link><pubDate>Sun, 29 Nov 2026 06:13:41 +0100</pubDate></item></channel></rss>`;
const ATOM = `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title>
<entry><title type="html">Claude et l&amp;apos;IA : le point</title><link rel="self" href="https://blog.example.org/self"/><link rel="alternate" type="text/html" href="https://blog.example.org/ia?utm_campaign=x"/><published>2026-11-29T04:00:00Z</published><updated>2026-11-29T05:00:00Z</updated><summary>Résumé court</summary></entry></feed>`;
const YABILADI = `<rss version="2.0"><channel><item><title><![CDATA[Toronto accueillera une rencontre]]></title><link>https://www.yabiladi.com/articles/details/1/a.html?utm_source=rss_yabiladi</link><pubDate>2026-11-28T19:55:00+01:00</pubDate><link>https://www.yabiladi.com/articles/details/1/a.html</link></item></channel></rss>`;
const RMC = `<rss version="2.0"><channel><item><title><![CDATA[Racing Club de Lens]]></title><link>https://rmcsport.bfmtv.com/football/racing-club-de-lens_DN-201411280294.html</link><pubDate>${H(1)}</pubDate></item>
<item><title><![CDATA[DIRECT. PSG-Lorient: suivez le match de la 12e journée de Ligue 1]]></title><link>https://rmcsport.bfmtv.com/football/ligue-1/psg-lorient_LN-202611280001.html</link><pubDate>${H(1)}</pubDate></item></channel></rss>`;

test('RSS : CDATA, entités, liens nettoyés, éléments incomplets ignorés', () => {
  const r = parseFeed(LEMONDE, { source: 'Le Monde', categorie: 'politique', now: NOW });
  assert.equal(r.length, 1);
  assert.equal(r[0].titre, 'Budget 2027 : le Sénat adopte la loi de finances');
  assert.equal(r[0].lien, 'https://www.lemonde.fr/politique/article/2026/11/29/budget.html', 'utm et xtor retirés');
  assert.equal(r[0].resume, 'Le texte repart à l’Assemblée.');
  assert.equal(r[0].source, 'Le Monde'); assert.equal(r[0].categorie, 'politique');
  assert.equal(new Date(r[0].publie).getTime(), Math.floor((NOW - 2 * 36e5) / 1000) * 1000);
});
test('RSS : entités numériques, nommées et doublement encodées', () => {
  const f = parseFeed(FIGARO, { now: NOW })[0];
  assert.equal(f.titre, 'L\'euro baisse face au dollar : ce qu\'il faut savoir');
  assert.equal(f.resume, 'La monnaie unique recule de 0,3 %.');
  assert.equal(new Date(f.publie).toISOString(), '2026-11-29T04:30:00.000Z', 'décalage +0100 pris en compte');
  assert.equal(parseFeed(FRANCEINFO, { now: NOW })[0].titre, 'Enarque, pianiste, stratège... Qui est cet homme ?');
  assert.equal(decodeEntities('&eacute;&amp;&#233;&#x2019;&unknown;&#0;'), 'é&é’&unknown;&#0;');
  assert.equal(plainText('<p>Un <b>texte</b>&nbsp;propre</p>'), 'Un texte propre');
});
test('Atom : lien « alternate », dates publiées, titre HTML', () => {
  const a = parseFeed(ATOM, { now: NOW });
  assert.equal(a.length, 1);
  assert.equal(a[0].lien, 'https://blog.example.org/ia');
  assert.equal(a[0].titre, "Claude et l'IA : le point");
  assert.equal(a[0].publie, '2026-11-29T04:00:00.000Z');
  assert.equal(a[0].resume, 'Résumé court');
});
test('flux à deux balises <link> et dates ISO (Yabiladi) ; pages « dossier » BFM / RMC ignorées ; « DIRECT. » normalisé', () => {
  const y = parseFeed(YABILADI, { now: NOW });
  assert.equal(y[0].lien, 'https://www.yabiladi.com/articles/details/1/a.html');
  assert.equal(y[0].publie, '2026-11-28T18:55:00.000Z');
  const r = parseFeed(RMC, { now: NOW });
  assert.equal(r.length, 1);
  assert.equal(r[0].titre, 'En direct : PSG-Lorient: suivez le match de la 12e journée de Ligue 1');
  assert.equal(parseFeed('pas du xml', { now: NOW }).length, 0);
  assert.equal(parseFeed('', { now: NOW }).length, 0);
});
test('titres : suffixe de média retiré, bornés ; liens : suivi retiré', () => {
  assert.equal(cleanTitle('La Bourse de Paris recule - Le Figaro'), 'La Bourse de Paris recule');
  assert.equal(cleanTitle('Fusion | BFM Business'), 'Fusion');
  assert.ok(cleanTitle('mot '.repeat(100)).length <= 200);
  assert.equal(cleanLink('https://x.fr/a?id=3&utm_source=a&fbclid=z#frag'), 'https://x.fr/a?id=3');
  assert.equal(cleanLink('pas une url'), '');
});
test('déduplication : même lien (www, slash, paramètres) et titres quasi identiques', () => {
  const mk = (titre, lien) => ({ titre, lien, categorie: 'finance', publie: new Date(NOW).toISOString() });
  const d = dedupe([
    mk('Le CAC 40 termine en hausse portée par le luxe', 'https://www.a.fr/x'), mk('autre sujet complètement différent ici', 'https://a.fr/x/'),
    mk('CAC 40 : la Bourse de Paris termine en hausse, portée par le luxe', 'https://b.fr/y'), mk('Immobilier : les prix baissent encore en novembre', 'https://c.fr/z')]);
  assert.deepEqual(d.map((x) => x.lien), ['https://www.a.fr/x', 'https://c.fr/z']);
});

// ---------- personnalisation ----------
const DATA = {
  ordres: [{ nom: 'Alphabet Inc.' }, { nom: 'Anthropic, PBC' }, { nom: 'Amundi MSCI World Swap UCITS ETF' }, { nom: 'Airbus SE' }],
  clients: [{ nom: 'Client A' }], projets: [{ type: 'Entreprise', nom: 'Micro-entreprise' }, { type: 'Immobilier', nom: 'Résidence Test', devise: 'MAD' }],
};
const item = (titre, categorie, h = 2, extra = {}) => ({ titre, lien: `https://ex.fr/${norm(titre).replace(/ /g, '-')}`, categorie, source: 'Test', publie: new Date(NOW - h * 36e5).toISOString(), resume: '', ...extra });

test('mots-clés déduits des données : titres, ETF, clients, entreprise, immeuble marocain, centres d\'intérêt', () => {
  const kw = keywordsFromData(DATA, DEFAULT_INTERETS);
  const has = (k, label) => kw.some((x) => x.kw === k && (!label || x.label.includes(label)));
  assert.ok(has('alphabet', 'Alphabet')); assert.ok(has('google', 'Alphabet')); assert.ok(has('anthropic', 'Anthropic')); assert.ok(has('claude'));
  assert.ok(has('msci', 'ETF') || has('msci world', 'ETF'));
  assert.ok(has('airbus')); assert.ok(has('talan', 'client Client A')); assert.ok(has('givenchy', 'client Client A'));
  assert.ok(!kw.some((x) => x.kw === 'micro entreprise' && x.kind === 'entreprise'), 'nom générique d\'entreprise ignoré');
  assert.ok(has('urssaf', 'ton entreprise')); assert.ok(has('immobilier maroc', 'Maroc'));
  assert.ok(has('lvmh') && has('maroc') && has('cac 40') && has('football'));
  assert.ok(has('ia', 'intelligence artificielle') && has('openai'));
  assert.deepEqual(parseInterests('a, b;c\n d'), ['a', 'b', 'c', 'd']);
  assert.ok(keywordsFromData({}, '').length === 0);
});
test('correspondance : mots entiers, pluriels, accents ; la raison est celle de la donnée', () => {
  const kw = keywordsFromData(DATA, DEFAULT_INTERETS);
  const m = (t) => matchKeywords(item(t, 'finance'), kw).map((x) => x.label);
  assert.ok(m('Google lance une nouvelle version de Gemini').includes('ton titre Alphabet'));
  assert.ok(m('Anthropic lève des fonds').some((l) => /Anthropic/.test(l)));
  assert.ok(m('Les cotisations URSSAF des micro-entrepreneurs évoluent').includes('URSSAF'));
  assert.ok(m('Client A remporte un contrat').includes('ton client Client A'));
  assert.ok(m('Le dirham se renforce, le Maroc attire les investisseurs').some((l) => /Maroc/.test(l)));
  assert.deepEqual(m('Le chat ia du voisin'), ['intelligence artificielle'], '« ia » reconnu comme mot entier');
  assert.deepEqual(m('Une ambiance idéale'), [], 'pas de faux positif sur « ia » dans un autre mot');
  assert.deepEqual(m('Météo du week-end'), []);
});
test('score : fraîcheur, catégorie, mots-clés ; classement et « Pour toi » équilibré', () => {
  const kw = keywordsFromData(DATA, DEFAULT_INTERETS);
  const fresh = scoreItem(item('Titre neutre numéro un', 'finance', 1), kw, NOW), old = scoreItem(item('Titre neutre numéro un', 'finance', 60), kw, NOW);
  assert.ok(fresh.score > old.score * 3);
  const liked = scoreItem(item('Alphabet dévoile ses résultats', 'finance', 1), kw, NOW);
  assert.ok(liked.score > fresh.score * 2); assert.deepEqual(liked.reasons.slice(0, 1), ['ton titre Alphabet']);
  const items = [item('Réforme des retraites : nouveau vote', 'politique', 1), item('Réforme des retraites : second vote demain', 'politique', 1.5), item('Municipales : les candidats se déclarent', 'politique', 2), item('Alphabet bat les attentes', 'finance', 3), item('Le PSG s’impose en Ligue des champions', 'sport', 2), item('Prix de l’immobilier à Casablanca', 'maroc', 4), item('Un autre sujet banal', 'tech', 1)];
  const r = rank(items, kw, NOW);
  assert.ok(r[0].reasons.length, 'le mieux classé est lié à tes données');
  assert.ok(r.slice(0, 2).some((x) => x.titre === 'Alphabet bat les attentes'), 'ton titre Alphabet est en tête');
  assert.ok(r.findIndex((x) => x.titre === 'Un autre sujet banal') > r.findIndex((x) => x.titre === 'Alphabet bat les attentes'));
  const f = forYou(items, kw, { n: 5, now: NOW });
  assert.ok(f.length === 5);
  assert.ok(f.filter((x) => x.categorie === 'politique').length <= 2, 'la politique ne noie pas le reste');
  assert.ok(f.slice(0, 3).every((x) => x.reasons.length), 'les articles liés aux données passent en premier');
  assert.deepEqual(rank(items, kw, NOW, ['sport']).map((x) => x.categorie), ['sport']);
});

// ---------- marchés, portefeuille, notification ----------
const MARCHES_DEMO = [{ code: '^FCHI', label: 'CAC 40', prix: 8156.09, veille: 8044.84 }, { code: '^GSPC', label: 'S&P 500', prix: 7100, veille: 7150 }, { code: 'EURMAD=X', label: 'EUR/MAD', prix: 10.961, veille: 10.9 }];
test('formats : variations signées avec espace insécable, changes sans variation', () => {
  assert.equal(pctSigned(0.0138), '+1,4 %'); assert.equal(pctSigned(-0.007), '−0,7 %'); assert.equal(pctSigned(0), '0,0 %');
  assert.equal(formatMarche(MARCHES_DEMO[0]), 'CAC 40 +1,4 %'); assert.equal(formatMarche(MARCHES_DEMO[2]), 'EUR/MAD 10,96');
  assert.equal(dateLong('2026-11-29'), 'dimanche 29 novembre');
  assert.equal(ago(new Date(NOW - 5 * 60000).toISOString(), NOW), 'il y a 5 min'); assert.equal(ago(new Date(NOW - 3 * 36e5).toISOString(), NOW), 'il y a 3 h'); assert.equal(ago(new Date(NOW - 30 * 36e5).toISOString(), NOW), 'hier');
});
test('portefeuille du jour : valeur, variation, plus gros mouvement', () => {
  const ordres = [{ date: '2025-01-01', symbole: 'AAA', nom: 'Titre A', sens: 'Achat', quantite: 10, prix: 100, frais: 0, devise: 'EUR' }, { date: '2025-01-01', symbole: 'BBB', nom: 'Titre B', sens: 'Achat', quantite: 5, prix: 100, frais: 0, devise: 'USD' }];
  const d = portfolioDay(ordres, { AAA: { prix: 110, veille: 100, devise: 'EUR' }, BBB: { prix: 100, veille: 100, devise: 'USD' } }, (c) => (c === 'EUR' ? 1 : 0.9));
  assert.ok(Math.abs(d.delta - 100) < 1e-6 && Math.abs(d.pct - 100 / 1450) < 1e-6, JSON.stringify(d));
  assert.equal(d.top.nom, 'Titre A');
  assert.equal(portfolioDay([], {}), null); assert.equal(portfolioDay(ordres, {}), null);
});
test('notification du matin : marchés + politique + sport + finance/maroc, ≤ 240 caractères, raisons connues', () => {
  const kw = keywordsFromData(DATA, DEFAULT_INTERETS);
  const items = [
    item('Budget 2027 : le Sénat adopte la loi de finances après une nuit de débats très tendus sur les recettes', 'politique', 1),
    item('Ligue 1 : le PSG s’impose à Lorient et conforte sa place de leader du championnat de France', 'sport', 2),
    item('Alphabet dépasse les attentes au troisième trimestre grâce au cloud et à l’intelligence artificielle', 'finance', 3),
    item('Immobilier au Maroc : les prix résidentiels repartent à la hausse à Casablanca et Rabat', 'maroc', 3),
    item('Quatrième article de moindre intérêt à ne pas toujours afficher dans la notification', 'tech', 5)];
  const b = composeBriefing({ marches: MARCHES_DEMO, pfDay: { pct: 0.0123 }, items, keywords: kw, today: '2026-11-29', now: NOW });
  assert.equal(b.title, 'Briefing du matin · dimanche 29 novembre');
  assert.ok(b.body.length <= 240, `longueur ${b.body.length}`);
  const lines = b.body.split('\n');
  assert.ok(lines[0].startsWith('📈 CAC 40 +1,4 %') && lines[0].includes('Portefeuille +1,2 %'));
  assert.ok(lines.some((l) => l.startsWith('🏛 Budget 2027')) && lines.some((l) => l.startsWith('⚽ ')));
  assert.ok(lines.some((l) => l.includes('Alphabet')), 'l\'article lié à son portefeuille est retenu');
  assert.ok(b.why.includes('ton titre Alphabet'));
  assert.ok(lines.length >= 4 && lines.length <= 5);
  // catégories choisies
  const onlySport = composeBriefing({ marches: MARCHES_DEMO, items, keywords: kw, categories: ['sport'], today: '2026-11-29', now: NOW });
  assert.ok(!/🏛|💶/.test(onlySport.body) && /⚽/.test(onlySport.body));
  // sans aucune donnée : texte vide de titres mais pas d'erreur
  const empty = composeBriefing({ today: '2026-11-29', now: NOW });
  assert.equal(empty.body, ''); assert.equal(empty.picks.length, 0);
  // jamais au-delà de la limite, même avec des titres énormes
  const huge = [item('x'.repeat(400) + ' y', 'politique'), item('z'.repeat(400) + ' w', 'sport'), item('q'.repeat(400) + ' r', 'finance')];
  assert.ok(composeBriefing({ marches: MARCHES_DEMO, items: huge, keywords: [], today: '2026-11-29', now: NOW }).body.length <= 240);
});

// ---------- collecte robuste ----------
test('collecte : un flux en échec ou trop lent n\'empêche rien ; doublons et vieux articles écartés ; rapport par flux', async () => {
  const feeds = [{ id: 'a', source: 'A', categorie: 'politique', url: 'https://a.test/rss' }, { id: 'b', source: 'B', categorie: 'sport', url: 'https://b.test/rss' }, { id: 'c', source: 'C', categorie: 'finance', url: 'https://c.test/rss' }, { id: 'd', source: 'D', categorie: 'tech', url: 'https://d.test/rss' }];
  const old = `<rss><channel><item><title>Vieil article très ancien de la semaine dernière</title><link>https://a.test/old</link><pubDate>${new Date(NOW - 20 * 864e5).toUTCString()}</pubDate></item></channel></rss>`;
  const fetchImpl = async (url, { signal }) => {
    if (url.includes('a.test')) return { ok: true, text: async () => LEMONDE.replace(/<pubDate>[^<]*<\/pubDate>/, `<pubDate>${H(2)}</pubDate>`) + '' };
    if (url.includes('b.test')) return { ok: false, status: 403, text: async () => '' };
    if (url.includes('c.test')) return new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));
    return { ok: true, text: async () => old };
  };
  const t0 = Date.now();
  const r = await collectFeeds(feeds, { fetchImpl, timeoutMs: 80, now: NOW });
  assert.ok(Date.now() - t0 < 2000);
  assert.equal(r.items.length, 1); assert.equal(r.items[0].source, 'A');
  const by = Object.fromEntries(r.report.map((x) => [x.id, x]));
  assert.equal(by.a.ok, true); assert.match(by.b.error, /403/); assert.equal(by.c.ok, false); assert.equal(by.d.ok, true);
  // un seul flux valide aurait suffi : jamais d'exception
  const none = await collectFeeds(feeds, { fetchImpl: async () => { throw new Error('réseau coupé'); }, timeoutMs: 50, now: NOW });
  assert.equal(none.items.length, 0); assert.equal(none.report.every((x) => !x.ok), true);
});
test('collecte des marchés : API Yahoo analysée, indice manquant ignoré', async () => {
  const chart = (price, prev, cur) => JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: price, chartPreviousClose: prev, currency: cur } }] } });
  const fetchImpl = async (url) => {
    if (url.includes('%5EFCHI')) return { ok: true, text: async () => chart(8156.09, 8044.84, 'EUR') };
    if (url.includes('EURMAD')) return { ok: true, text: async () => chart(10.96, 10.9, 'MAD') };
    return { ok: false, status: 404, text: async () => '' };
  };
  const r = await collectMarches(MARCHES, { fetchImpl, timeoutMs: 100 });
  assert.deepEqual(r.marches.map((m) => m.code), ['^FCHI', 'EURMAD=X']);
  assert.equal(r.marches[0].veille, 8044.84); assert.ok(r.errors.length >= 3);
});
test('liste des flux : identifiants uniques, catégories connues, https, plusieurs sources par catégorie', () => {
  const ids = FEEDS.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(FEEDS.every((f) => CAT_BY_ID[f.categorie] && /^https:\/\//.test(f.url) && f.source));
  for (const c of CATEGORIES) assert.ok(FEEDS.filter((f) => f.categorie === c.id).length >= 3, `catégorie ${c.id} : au moins 3 flux`);
  assert.ok(MARCHES.length >= 5);
});
