// Affichage SIMPLE (par défaut pour l'utilisateur) : menu réduit, accueil épuré, « À faire », analyses repliées, opérations par jour,
// filtres compacts, menu du compte, bascule Simple / Complet. Fausse API. Captures /tmp/simple-*.png.
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

buildDist('/tmp/dist-simple'); const srv = await serveDist(8813, '/tmp/dist-simple');
const b = await launch();
let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
async function open(dev, prefs = {}) {
  const ctx = await b.newContext(dev); const db = buildMockDb();
  await installMockApi(ctx, db); await initSession(ctx, makeSession(), { uiMode: 'simple', ...prefs });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection/.test(m.text())) p.errs.push(m.text()); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.page .card');
  return { ctx, p, db };
}
const vis = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => e.offsetParent !== null).length);
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');

{
  console.log('—— Ordinateur');
  const { ctx, p, db } = await open({ viewport: { width: 1280, height: 900 } });
  ok((await p.$eval('html', (e) => e.dataset.ui)) === 'simple', 'affichage simple par défaut');
  const nav = await p.$$eval('.nav > a', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
  ok(nav.length <= 6 && ['Accueil', 'Opérations', 'Immobilier', 'Patrimoine', 'Conseils'].every((x) => nav.includes(x)), 'menu : 5 sections principales', nav.join(', '));
  ok(await vis(p, '.navsub a') === 0, 'menu : le reste est replié sous « Plus »');
  await p.click('.navmore'); await p.waitForTimeout(150);
  ok(await vis(p, '.navsub a') >= 6, 'menu : « Plus » déplie Bourse, Impôt, Objectifs…');
  ok(await vis(p, '.filebox button') === 1, 'pied du menu : un seul bouton (compte)');
  await p.click('.acctbtn'); await p.waitForSelector('.acctmenu');
  const menu = await txt(p, '.acctmenu');
  ok(/Exporter en Excel/.test(menu) && /Se déconnecter/.test(menu) && /Affichage complet/.test(menu), 'menu du compte : export, affichage, déconnexion');
  await p.keyboard.press('Escape'); await p.mouse.click(700, 20); await p.waitForTimeout(100);
  // accueil
  ok((await txt(p, '.top h1')).startsWith('Accueil'), 'accueil : titre « Accueil »');
  ok(await vis(p, '.top .seg') === 0, 'accueil : pas de filtre d’activité en haut');
  ok(await vis(p, '.hero-cash') === 1 && /Cashflow calculé/.test(await txt(p, '.hero-cash')) && /banque/.test(await txt(p, '.hero-cash')), 'accueil : cashflow calculé (+ banque en petit) sous le patrimoine');
  ok(await vis(p, '.stats3 .st') === 3, 'accueil : 3 chiffres (revenus, dépenses, résultat)');
  ok(await vis(p, '.card.todo') === 1, 'accueil : carte « À faire »');
  ok(!(await txt(p, '.card.todo')).includes('Écart de trésorerie'), 'À faire : aucune alerte d’écart de trésorerie');
  ok(await vis(p, '.togbtn') === 0, 'aucun bouton « replier » sur les cartes');
  const cards = await vis(p, '.page > .card, .page > .row2, .page > .hero');
  ok(cards <= 6, 'accueil : 6 blocs visibles au plus', String(cards));
  ok(await vis(p, '.page .adv') === 0 && await p.$('.advtoggle') !== null, 'analyses détaillées repliées + bouton pour les afficher');
  await p.screenshot({ path: '/tmp/simple-dash-d.png' });
  await p.click('.advtoggle'); await p.waitForTimeout(250);
  ok(await vis(p, '.page .adv') >= 3, 'le bouton affiche l’analyse détaillée (santé, trésorerie, suivi mensuel…)');
  await p.click('.hero-cash'); await p.waitForSelector('.modal');
  ok((await txt(p, '.modal')).includes('Différence'), 'clic sur le cashflow : calcul détaillé et différence avec la banque');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // opérations
  await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.txlist.simple');
  ok(await vis(p, '.txlist.simple .dayrow') >= 3, 'opérations : regroupées par jour');
  ok(await vis(p, '.txlist.simple thead') === 0 && await vis(p, '.c-cat') === 0, 'opérations : pas de colonnes Catégorie / Activité / Nature');
  ok(await vis(p, '.opsadv select') === 0, 'opérations : filtres avancés repliés');
  await p.click('.opsbar .seg button:has-text("Revenus")'); await p.waitForTimeout(200);
  const amts = await p.$$eval('.txlist.simple .c-amt', (els) => els.slice(0, 8).map((e) => e.innerText));
  ok(amts.length && amts.every((a) => a.trim().startsWith('+')), 'opérations : « Revenus » ne montre que des entrées', amts.join(' | '));
  await p.click('.opsbar button:has-text("Filtres")'); await p.waitForTimeout(150);
  ok(await vis(p, '.opsadv select') === 3, 'opérations : « Filtres » montre activité, catégorie, nature');
  await p.selectOption('.opsadv select[aria-label="Activité"]', 'Immobilier'); await p.waitForTimeout(300);
  ok((await txt(p, '.opsbar button:has-text("Filtres")')).includes('(1)'), 'opérations : nombre de filtres actifs affiché');
  await p.screenshot({ path: '/tmp/simple-ops-d.png' });
  await p.fill('.opsbar input[type=search]', 'zzzz-introuvable'); await p.waitForTimeout(200);
  ok((await txt(p, '.opscard')).includes('Aucune opération'), 'opérations : recherche sans résultat');
  // immobilier : loyers et locataires d'abord
  await p.goto(srv.url + '/#/immo'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  const immoTxt = await txt(p, '.page');
  ok(/Suivi des loyers/.test(immoTxt) && /Locataires/.test(immoTxt), 'immobilier : loyers et locataires visibles');
  ok(!/Comptes entre associés/.test(immoTxt) && /Afficher le détail/.test(immoTxt), 'immobilier : associés et analyses dans le détail');
  // bascule complet / simple depuis les paramètres
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.ui-tile');
  await p.click('.ui-tile[data-ui="complet"]'); await p.waitForTimeout(300);
  ok((await p.$eval('html', (e) => e.dataset.ui)) === 'complet', 'paramètres : passage en affichage complet');
  await p.goto(srv.url + '/#/dashboard'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  ok(await vis(p, '.togbtn') > 3 && await vis(p, '.top .seg') === 1 && await p.$('.advtoggle') === null, 'complet : toutes les cartes, filtres et outils reviennent');
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.ui-tile');
  await p.click('.ui-tile[data-ui="simple"]'); await p.waitForTimeout(300);
  ok((await p.$eval('html', (e) => e.dataset.ui)) === 'simple', 'paramètres : retour à l’affichage simple');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
{
  console.log('—— iPhone');
  const { ctx, p } = await open(devices['iPhone 14']);
  ok(await vis(p, '.cardtools') === 0, 'iPhone : aucun outil de carte (agrandir / replier)');
  ok(await vis(p, '.hero-act') === 3, 'iPhone : 3 actions rapides (sans doublon « Masquer »)');
  const w = await p.$eval('.hero-cash', (e) => ({ w: e.scrollWidth, cw: e.clientWidth, h: e.offsetHeight }));
  ok(w.w <= w.cw + 1 && w.h < 50, 'iPhone : cashflow sur une ligne', JSON.stringify(w));
  await p.screenshot({ path: '/tmp/simple-dash-m.png', fullPage: true });
  await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.txlist.simple');
  ok(await vis(p, '.top .seg') === 0, 'iPhone : opérations sans double barre de filtres');
  await p.screenshot({ path: '/tmp/simple-ops-m.png' });
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
{
  const { ctx, p } = await open(devices['iPhone 14'], { theme: 'dark' });
  await p.screenshot({ path: '/tmp/simple-dash-dark.png' });
  ok(!p.errs.length, 'sombre : aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
