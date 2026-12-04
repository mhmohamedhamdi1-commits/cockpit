// Parcours navigateur du briefing (fausse API) : écran Actualités, « Pour toi », onglets, réglages du briefing, exemple de notification.
//   DIST_DIR=/tmp/dist-news PORT=8805 node tests/news-ui.mjs
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, sessionInit } from './mock-api.mjs';
const DIST = process.env.DIST_DIR || '/tmp/dist-news'; buildDist(DIST);
const srv = await serveDist(Number(process.env.PORT) || 8805, DIST);
const b = await launch(); let fails = 0, n = 0;
const ok = (c, l, x = '') => { n++; if (!c) fails++; console.log(`${c ? '✅' : '❌'} ${l}${!c && x ? ' — ' + x : ''}`); };
for (const [name, opts] of [['PC', { viewport: { width: 1440, height: 1100 } }], ['iPhone', devices['iPhone 14']]]) {
  const ctx = await b.newContext(opts); const db = buildMockDb(); await installMockApi(ctx, db);
  await ctx.addInitScript(sessionInit, makeSession(), { lang: 'fr' });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|realtime|Failed to fetch|favicon|status of 4/i.test(m.text())) errs.push(m.text().slice(0, 160)); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.page .card');
  await p.goto(srv.url + '/#/news'); await p.waitForSelector('.news-item', { timeout: 10000 });
  const txt = await p.$eval('.page', (e) => e.innerText);
  ok(/Marchés/.test(txt) && /CAC 40/.test(txt) && /EUR\/MAD/.test(txt), `${name} : bande Marchés`);
  ok(/Mon portefeuille/.test(txt), `${name} : variation du portefeuille`);
  const mine = await p.$eval('.card:has(h2:text("Pour toi"))', (e) => e.innerText);
  ok(/ton titre Alphabet/.test(mine) && /ACME|luxe/.test(mine), `${name} : « Pour toi » avec la raison (titre Alphabet, ACME…)`);
  ok((await p.$$eval('.news-item[target="_blank"][rel*="noopener"]', (a) => a.length)) >= 10, `${name} : liens externes sécurisés`);
  await p.click('.card:has(h2:text("Toutes les actualités")) .seg button:has-text("Sport")'); await p.waitForTimeout(200);
  const sp = await p.$$eval('.card:has(h2:text("Toutes les actualités")) .news-item .nt', (e) => e.map((x) => x.textContent));
  ok(sp.length >= 3 && sp.every((t) => /PSG|Bleus|Formule|Ligue/.test(t)), `${name} : onglet Sport`, sp.join('|'));
  ok(await p.$('button:has-text("Actualiser")'), `${name} : bouton Actualiser`);
  // réglages
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.card:has(h2:text("Briefing du matin"))');
  await p.click('.card:has(h2:text("Briefing du matin")) .chipbtn:has-text("Tech")'); await p.waitForTimeout(500);
  const cats = (db.params.find((x) => x.cle === 'actus_categories') || {}).valeur || '';
  ok(cats && !cats.includes('tech') && cats.includes('politique'), `${name} : catégorie décochée enregistrée`, cats);
  await p.goto(srv.url + '/#/news'); await p.waitForSelector('.news-item');
  ok(!(await p.$$eval('.card:has(h2:text("Toutes les actualités")) .seg button', (b2) => b2.map((x) => x.textContent))).includes('Tech'), `${name} : l'onglet Tech disparaît`);
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.card:has(h2:text("Briefing du matin"))');
  await p.fill('.card:has(h2:text("Briefing du matin")) textarea', 'Kering, Rolex'); await p.press('.card:has(h2:text("Briefing du matin")) textarea', 'Tab'); await p.waitForTimeout(500);
  ok(((db.params.find((x) => x.cle === 'actus_interets') || {}).valeur) === 'Kering, Rolex', `${name} : centres d'intérêt enregistrés`);
  await p.click('.card:has(h2:text("Briefing du matin")) button:has-text("Voir un exemple")'); await p.waitForSelector('.notifprev', { timeout: 8000 });
  const np = await p.$eval('.notifprev', (e) => e.innerText);
  ok(/Briefing du matin/.test(np) && /CAC 40/.test(np) && np.length < 330, `${name} : exemple de notification`, np.slice(0, 120));
  await p.screenshot({ path: `/tmp/news-ui-${name}.png` });
  ok(!errs.length, `${name} : aucune erreur JS`, errs.join('|')); await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
