// Glisser pour supprimer : bureau (souris) et iPhone (tactile), annulation. node tests/swipe-ui.mjs
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';
const DIST = '/tmp/dist-swipe'; buildDist(DIST);
const srv = await serveDist(Number(process.env.PORT) || 8806, DIST);
const b = await launch(); let fails = 0, n = 0;
const ok = (c, l, x = '') => { n++; if (!c) fails++; console.log(`${c ? '✅' : '❌'} ${l}${!c && x ? ' — ' + x : ''}`); };
async function open(device) {
  const ctx = await b.newContext(device); const db = buildMockDb(); await installMockApi(ctx, db); await initSession(ctx, makeSession(), {});
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.goto(srv.url + '/'); await p.waitForSelector('.page .card'); await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.txlist tbody tr.swipe-row'); await p.waitForTimeout(400);
  return { ctx, p, db };
}
const drag = async (p, sel, dx) => { const r = await (await p.$(sel)).boundingBox(); const y = r.y + r.height / 2, x0 = r.x + r.width / 2; await p.mouse.move(x0, y); await p.mouse.down(); for (let i = 1; i <= 8; i++) await p.mouse.move(x0 + (dx * i) / 8, y); await p.mouse.up(); await p.waitForTimeout(350); };
for (const [name, dev] of [['bureau (souris)', { viewport: { width: 1300, height: 900 } }], ['iPhone', { ...devices['iPhone 14'], hasTouch: false }]]) {
  console.log('——', name);
  const { ctx, p, db } = await open(dev);
  const row = '.txlist tbody tr.swipe-row >> nth=0';
  const first = await p.$eval(row, (e) => e.innerText.split('\n')[0]);
  // glisser vers la droite : le bouton Supprimer apparaît à gauche
  await drag(p, row, 140);
  ok(await p.$eval(row, (e) => e.classList.contains('swiped') && e.classList.contains('show-left')), 'glisser vers la droite : la ligne s\'ouvre');
  ok(await (await p.$(row + ' >> .swipe-del.left')).isVisible(), 'glisser vers la droite : le bouton « Supprimer » est visible');
  ok(!(await p.$('.modal')), 'un glissement n\'ouvre pas l\'opération');
  // appui ailleurs : se referme
  await p.mouse.click(5, 5); await p.waitForTimeout(350);
  ok(!(await p.$eval(row, (e) => e.classList.contains('swiped'))), 'appui ailleurs : la ligne se referme');
  // glisser vers la gauche
  await drag(p, row, -140);
  ok(await p.$eval(row, (e) => e.classList.contains('show-right')), 'glisser vers la gauche : le bouton apparaît à droite');
  // petit glissement : pas d'ouverture
  await p.mouse.click(5, 5); await p.waitForTimeout(300);
  await drag(p, row, 30);
  ok(!(await p.$eval(row, (e) => e.classList.contains('swiped'))), 'petit glissement : la ligne revient');
  // suppression
  const nBefore = db.tx.filter((t) => !t.deleted_at).length;
  await drag(p, row, 140);
  await p.click(row + ' >> .swipe-del.left'); await p.waitForTimeout(900);
  const nAfter = db.tx.filter((t) => !t.deleted_at).length;
  ok(nAfter === nBefore - 1, 'appui sur « Supprimer » : l\'opération est supprimée', `${nBefore} → ${nAfter}`);
  ok(!!(await p.$('.toast .toast-act')), 'message « Opération supprimée » avec « Annuler »');
  await p.click('.toast .toast-act'); await p.waitForTimeout(900);
  ok(db.tx.filter((t) => !t.deleted_at).length === nBefore, 'Annuler : l\'opération est rétablie à l\'identique', String(db.tx.filter((t) => !t.deleted_at).length));
  // clic simple : ouvre toujours l'opération
  await p.click('.txlist tbody tr.swipe-row >> nth=2 >> td.c-lib'); await p.waitForSelector('.modal', { timeout: 5000 });
  ok(true, 'un simple appui ouvre toujours l\'opération'); await p.keyboard.press('Escape');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join('|')); await ctx.close();
}

// vrai geste tactile (événements tactiles Chromium) sur iPhone
{
  console.log('—— iPhone (geste tactile réel)');
  const { ctx, p, db } = await open({ ...devices['iPhone 14'] });
  const cdp = await ctx.newCDPSession(p);
  const row = '.txlist tbody tr.swipe-row >> nth=1';
  const r = await (await p.$(row)).boundingBox(); const y = r.y + r.height / 2, x0 = r.x + 40;
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', x0); for (let i = 1; i <= 8; i++) { await touch('touchMove', x0 + i * 16); await p.waitForTimeout(16); } await touch('touchEnd', x0 + 128); await p.waitForTimeout(400);
  ok(await p.$eval(row, (e) => e.classList.contains('swiped')), 'geste tactile vers la droite : la ligne s\'ouvre');
  ok(await (await p.$(row + ' >> .swipe-del.left')).isVisible(), 'geste tactile : bouton « Supprimer » visible');
  const card = await p.$eval(row, (e) => { const c = e.getBoundingClientRect(), d = e.querySelector('.swipe-del.left').getBoundingClientRect(); return d.left >= c.left - 0.5 && d.right <= c.right + 0.5 && Math.abs(d.height - c.height) < 2; });
  ok(card, 'le bouton rouge reste dans les limites de la ligne (rien ne déborde)');
  // refermer par un appui ailleurs : la ligne doit redevenir strictement identique aux autres (aucun gris, aucun rouge résiduel)
  await p.touchscreen.tap(380, 20); await p.waitForTimeout(600);
  const st = await p.$eval(row, (e) => {
    const other = e.parentElement.querySelector('tr.swipe-row:not(:nth-child(2))') || e.nextElementSibling;
    const bg = (el) => getComputedStyle(el).backgroundColor;
    return { cls: e.className, td: bg(e.querySelector('td')), ref: bg(other.querySelector('td')), tr: bg(e), tf: getComputedStyle(e.querySelector('td')).transform, del: [...e.querySelectorAll('.swipe-del')].every((d) => d.getBoundingClientRect().width === 0 || getComputedStyle(d).display === 'none') };
  });
  ok(!/swiped|show-|dragging/.test(st.cls) && st.del && (st.tf === 'none' || /matrix\(1, 0, 0, 1, 0, 0\)/.test(st.tf)), 'refermée : aucun état ni bouton résiduel', JSON.stringify(st));
  ok(st.td === st.ref && st.tr === 'rgba(0, 0, 0, 0)', 'refermée au doigt : aucun fond gris (survol « collant » neutralisé)', JSON.stringify(st));
  await touch('touchStart', x0); for (let i = 1; i <= 8; i++) { await touch('touchMove', x0 + i * 16); await p.waitForTimeout(16); } await touch('touchEnd', x0 + 128); await p.waitForTimeout(400);
  const nBefore = db.tx.filter((t) => !t.deleted_at).length;
  const br = await (await p.$(row + ' >> .swipe-del.left')).boundingBox();
  await p.touchscreen.tap(br.x + br.width / 2, br.y + br.height / 2); await p.waitForTimeout(900);
  ok(db.tx.filter((t) => !t.deleted_at).length === nBefore - 1, 'appui tactile sur « Supprimer » : supprimée');
  await p.screenshot({ path: '/tmp/swipe-m.png' });
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join('|')); await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
