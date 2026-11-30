// Design « Revolut », thèmes et mode présentation (montants masqués) — fausse API, aucune base réelle.
//   node tests/ui-design.mjs      (captures : /tmp/design-<appareil>-<mode>-<écran>.png)
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

const DIST = process.env.DIST_DIR || '/tmp/dist-design';
buildDist(DIST);
const srv = await serveDist(Number(process.env.PORT) || 8801, DIST);
const b = await launch();
let fails = 0, n = 0;
const ok = (c, label, extra = '') => { n++; if (!c) fails++; console.log(`${c ? '✅' : '❌'} ${label}${!c && extra ? ' — ' + extra : ''}`); };
const money = /(\d[\d \u00a0\u202f.,]*[ \u00a0\u202f]?(€|MAD|\$|£|CHF|EUR|USD|GBP)(?![A-Za-z]))|([$£][ \u00a0]?\d)/;   // espaces simples seulement : innerText colle des éléments voisins avec des retours à la ligne
const ROUTES = ['dashboard', 'ops', 'immo', 'wealth', 'bourse', 'entreprise', 'impot', 'goals', 'imports', 'settings'];

async function session(opts = {}, prefs = {}) {
  const ctx = await b.newContext(opts.device || { viewport: { width: 1440, height: 1000 } });
  await installMockApi(ctx, buildMockDb());
  await initSession(ctx, makeSession(), { lang: 'fr', displayCur: 'EUR', ...prefs });
  await ctx.addInitScript(() => { document.addEventListener('readystatechange', () => { if (document.readyState === 'interactive') window.__attrs = `${document.documentElement.dataset.tc}/${document.documentElement.dataset.theme}`; }); });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|realtime|Failed to fetch|favicon|status of 4/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.page .card, .page .hero', { timeout: 20000 });
  return { ctx, p };
}
const go = async (p, r, wait = 700) => { await p.goto(`${srv.url}/#/${r}`); await p.waitForTimeout(wait); };
const cssVar = (p, v) => p.evaluate((x) => getComputedStyle(document.documentElement).getPropertyValue(x).trim().toLowerCase(), v);

try {
  // ---------- thèmes ----------
  {
    const { ctx, p } = await session();
    await go(p, 'settings', 900);
    const themes = await p.evaluate(async () => (await import('/js/theme.js')).THEMES);
    ok(themes.length >= 7, `thèmes proposés : ${themes.map((t) => t.label).join(', ')}`);
    ok((await p.$$('.tc-card')).length === themes.length && (await p.$$('.mode-tile')).length === 3, 'sélecteur visuel : 3 modes + grille de thèmes');
    for (const mode of ['light', 'dark']) {
      await p.click(`.mode-tile[data-mode="${mode}"]`); await p.waitForTimeout(150);
      ok(await p.evaluate((m) => document.documentElement.dataset.theme === m, mode), `mode ${mode} appliqué`);
      for (const t of themes) {
        await p.click(`.tc-card[data-tc="${t.id}"]`); await p.waitForTimeout(100);
        const i = mode === 'dark' ? 1 : 0;
        const got = { tc: await p.evaluate(() => document.documentElement.dataset.tc), accent: await cssVar(p, '--tc-accent'), primary: await cssVar(p, '--tc-primary'), ink: await cssVar(p, '--tc-primary-ink') };
        ok(got.tc === t.id && got.accent === t.accent[i].toLowerCase() && got.primary === t.primary[i].toLowerCase() && got.ink === t.primaryInk[i].toLowerCase(), `thème ${t.label} (${mode}) : variables CSS = aperçu`, JSON.stringify(got));
        const metaOk = await p.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].every((m) => m.content === getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()));
        if (t.id === 'classique' || t.id === 'minuit') ok(metaOk, `meta theme-color suit le fond (${t.label}, ${mode})`);
      }
    }
    // survie au rechargement + pas de flash
    await p.click('.mode-tile[data-mode="dark"]'); await p.click('.tc-card[data-tc="corail"]');
    await p.reload(); await p.waitForSelector('.page .card');
    ok(await p.evaluate(() => window.__attrs === 'corail/dark'), 'thème posé avant le premier affichage (pas de flash)', await p.evaluate(() => window.__attrs));
    ok(await p.evaluate(() => document.documentElement.dataset.tc === 'corail' && document.documentElement.dataset.theme === 'dark'), 'thème et mode mémorisés après rechargement');
    await go(p, 'dashboard', 500);
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('.hero')).backgroundImage.includes('gradient')), 'héros coloré avec un thème de couleur');
    ok(!p.errs.length, 'thèmes : aucune erreur JS', p.errs.join('|')); await ctx.close();
  }
  // ---------- l'œil sur chaque écran + masquage exhaustif ----------
  for (const [label, device] of [['bureau', { viewport: { width: 1440, height: 1000 } }], ['iphone', devices['iPhone 14']]]) {
    const { ctx, p } = await session({ device });
    for (const r of ROUTES) {
      await go(p, r, r === 'bourse' ? 1500 : 600);
      ok(await p.isVisible('.top [data-eye]'), `${label} : bouton œil visible sur ${r}`);
    }
    await ctx.close();
  }
  {
    const { ctx, p } = await session({}, { privacy: true });
    ok(await p.evaluate(() => document.body.classList.contains('privacy')), 'mode masqué mémorisé au démarrage');
    for (const act of ['Tout', 'Bourse']) {
      await p.click(`.top .seg button:has-text("${act}")`).catch(() => {});
      await go(p, 'dashboard', 900);
      const t = await p.evaluate(() => document.body.innerText);
      ok(!money.test(t), `tableau de bord (${act}) : aucun montant lisible`, (t.match(money) || [])[0]);
    }
    await p.click('.top .seg button:has-text("Tout")');
    for (const r of ROUTES.filter((x) => x !== 'dashboard')) {
      await go(p, r, r === 'bourse' ? 1800 : 800);
      const t = await p.evaluate(() => document.body.innerText);
      ok(!money.test(t), `${r} : aucun montant lisible`, (t.match(money) || [])[0]);
      const bare = await p.evaluate(() => [...document.querySelectorAll('.num, .kpi .v, table.rent td')].map((e) => e.innerText).filter((x) => /(?<![\d/])(\d{1,3}([\s  ]\d{3})+|\d+,\d{1,2}|\d{4,})(?![\d/])(?!\s?%)/.test(x.replace(/\b(19|20)\d{2}\b/g, ''))));
      ok(!bare.length, `${r} : aucun nombre brut dans les cellules numériques`, bare.slice(0, 3).join(' | '));
      const axes = await p.evaluate(() => [...document.querySelectorAll('.chart svg text')].map((e) => e.textContent.trim()).filter((x) => /^[−+-]?\d[\d.,\s ]*\s?[kM]$/.test(x)));
      ok(!axes.length, `${r} : axes de graphiques masqués`, axes.slice(0, 3).join(' | '));
    }
    // infobulle de graphique, fenêtre et notification
    await go(p, 'dashboard', 900);
    const chart = await p.$('.chart svg rect[fill="transparent"] >> nth=3'); if (chart) { await chart.hover(); await p.waitForTimeout(250); }
    ok(!money.test(await p.evaluate(() => (document.querySelector('.tip') || { innerText: '' }).innerText)), 'infobulle de graphique : aucun montant lisible');
    await p.keyboard.press('n'); await p.waitForSelector('.modal');
    await p.fill('.modal input.amount', '12,5'); await p.click('.modal .catgrid .cat >> nth=0');
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('.modal input.amount')).getPropertyValue('-webkit-text-security') === 'disc'), 'champ montant d\'un formulaire masqué');
    await p.fill('.modal input[aria-label="Libellé"]', 'Test présentation'); await p.click('.modal footer .btn.primary'); await p.waitForSelector('.toast');
    ok(!money.test(await p.evaluate(() => document.querySelector('.toast').innerText)), 'notification après saisie : aucun montant lisible', await p.evaluate(() => document.querySelector('.toast').innerText));
    ok(!p.errs.length, 'masquage : aucune erreur JS', p.errs.join('|')); await ctx.close();
  }
  // ---------- réversibilité, raccourci P, ce qui reste lisible ----------
  {
    const { ctx, p } = await session();
    const snap = () => p.evaluate(() => document.querySelector('.page').innerText);
    await p.waitForTimeout(1500);   // la carte « Où je me situe » se charge en différé : on photographie la page une fois stable
    const before = await snap();
    await p.keyboard.press('p'); await p.waitForTimeout(300);
    const hidden = await snap();
    ok(hidden !== before && !money.test(hidden), 'raccourci P : montants masqués');
    ok(/\d+\s?%/.test(hidden) && /(janv|févr|mars|avr|mai|juin|juil|août|sept|oct|nov|déc)\./.test(await p.evaluate(() => document.body.innerText)), 'pourcentages et dates restent lisibles');
    await p.keyboard.press('p'); await p.waitForTimeout(300);
    ok((await snap()) === before, 'réaffichage : texte rétabli à l\'identique');
    await p.click('.hero-act[data-eye]'); await p.waitForTimeout(250);
    ok(await p.evaluate(() => document.body.classList.contains('privacy')) && (await p.$eval('.hero-act[data-eye]', (e) => e.textContent)).includes('Afficher'), 'bouton « Masquer » du héros');
    await p.click('.top [data-eye]'); await p.waitForTimeout(250);
    ok(!(await p.evaluate(() => document.body.classList.contains('privacy'))) && (await snap()) === before, 'œil de la barre du haut : retour à l\'identique');
    // tri d'un tableau pendant le masquage (le tri utilise les vraies valeurs)
    await p.keyboard.press('p'); await go(p, 'ops', 700);
    const th = await p.$('.tbl th.sortable >> text=Montant'); if (th) { await th.click(); await th.click(); }
    ok(!money.test(await p.evaluate(() => document.body.innerText)), 'tri pendant le masquage : toujours masqué');
    await ctx.close();
  }
  // ---------- captures : bureau et iPhone, clair et sombre ----------
  for (const [label, device] of [['bureau', { viewport: { width: 1440, height: 2300 } }], ['iphone', devices['iPhone 14']]]) {
    for (const mode of ['light', 'dark']) {
      const { ctx, p } = await session({ device }, { theme: mode });
      for (const r of ['dashboard', 'immo', 'wealth', 'settings']) { await go(p, r, 900); await p.screenshot({ path: `/tmp/design-${label}-${mode}-${r}.png`, fullPage: label === 'iphone' }); }
      ok(!p.errs.length, `captures ${label} ${mode} sans erreur JS`, p.errs.join('|')); await ctx.close();
    }
  }
} catch (e) { fails++; console.log('❌ ÉCHEC DU SCÉNARIO :', e.message.split('\n').slice(0, 3).join(' | ')); }
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
