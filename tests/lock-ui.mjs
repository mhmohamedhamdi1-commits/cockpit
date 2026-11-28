// Verrouillage biométrique : authentificateur WebAuthn virtuel (Chromium), fausse API. node tests/lock-ui.mjs
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';
const DIST = '/tmp/dist-lock'; buildDist(DIST);
const srv = await serveDist(Number(process.env.PORT) || 8803, DIST);
const b = await launch(); const ctx = await b.newContext({ viewport: { width: 1300, height: 900 } });
await installMockApi(ctx, buildMockDb()); await initSession(ctx, makeSession(), {});
const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
const cdp = await ctx.newCDPSession(p);
await cdp.send('WebAuthn.enable');
const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
let fails = 0, n = 0; const ok = (c, l, x = '') => { n++; if (!c) fails++; console.log(`${c ? '✅' : '❌'} ${l}${!c && x ? ' — ' + x : ''}`); };
await p.goto(srv.url + '/'); await p.waitForSelector('.page .card');
ok(!(await p.$('.lockscreen')), 'sans verrouillage : l\'application s\'ouvre directement');
await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.card:has(h2:text("Verrouillage et session")) .toggle', { timeout: 10000 });
ok((await p.$eval('.card:has(h2:text("Verrouillage et session"))', (e) => e.innerText)).includes('plus de code à 6 chiffres'), 'carte « Verrouillage et session » affichée');
await p.click('.card:has(h2:text("Verrouillage et session")) .toggle'); await p.waitForTimeout(800);
ok(await p.evaluate(() => { const c = JSON.parse(localStorage.getItem('cockpit.lock.v1') || '{}'); return c.enabled && c.credId; }), 'verrouillage activé (clé d\'accès locale créée)');
ok(!!(await p.$('.card:has(h2:text("Verrouillage et session")) select')), 'choix du délai de verrouillage');
// nouvelle ouverture (session vierge de « dernière activité ») : verrouillé
await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });   // le temps de vérifier l'état verrouillé
await p.evaluate(() => sessionStorage.clear()); await p.reload(); await p.waitForSelector('.lockscreen', { timeout: 10000 });
ok(await p.evaluate(() => document.getElementById('app').hasAttribute('inert')), 'à l\'ouverture : l\'application est inaccessible derrière le verrou');
await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
await p.click('.lockscreen button.primary');
await p.waitForTimeout(1200);
ok(!(await p.$('.lockscreen')), 'vérification réussie (Face ID simulé) : déverrouillé automatiquement');
ok(!!(await p.waitForSelector('.page .card', { timeout: 15000 })), 'les données s\'affichent après déverrouillage');
// échec de la vérification
await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
await p.evaluate(() => sessionStorage.clear()); await p.reload(); await p.waitForSelector('.lockscreen'); await p.waitForTimeout(1500);
ok(!!(await p.$('.lockscreen')), 'vérification échouée : l\'application reste verrouillée');
ok((await p.$eval('.lockscreen', (e) => e.innerText)).length > 60, 'message affiché et bouton pour réessayer');
await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
await p.click('.lockscreen button.primary'); await p.waitForTimeout(1200);
ok(!(await p.$('.lockscreen')), 'réessai réussi : déverrouillé');
// retour récent : pas de nouveau verrou (délai 1 min)
await p.reload(); await p.waitForSelector('.page .card', { timeout: 15000 });
ok(!(await p.$('.lockscreen')), 'réouverture dans le délai : pas de nouvelle demande');
// verrouiller maintenant
await p.goto(srv.url + '/#/settings'); await p.waitForSelector('button:has-text("Verrouiller maintenant")');
await p.click('button:has-text("Verrouiller maintenant")'); await p.waitForTimeout(300);
ok(!!(await p.$('.lockscreen')), '« Verrouiller maintenant » affiche le verrou');
await p.waitForTimeout(100); await p.screenshot({ path: '/tmp/lock-1.png' });
await p.click('.lockscreen button.primary'); await p.waitForTimeout(1000);
ok(!(await p.$('.lockscreen')), 'déverrouillage après verrouillage manuel');
// désactivation
await p.click('.card:has(h2:text("Verrouillage et session")) .toggle'); await p.waitForTimeout(400);
ok(await p.evaluate(() => !JSON.parse(localStorage.getItem('cockpit.lock.v1')).enabled), 'verrouillage désactivable');
ok(!errs.length, 'aucune erreur JS', errs.join('|'));
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
