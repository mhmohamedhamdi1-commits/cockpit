// Outil visuel (non exécuté par la recette) : captures d'une ligne glissée — node tests/_swipe-shot.mjs [--dark] [--desktop]
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';
buildDist('/tmp/dist-swipe'); const srv = await serveDist(8807, '/tmp/dist-swipe');
const b = await launch(); const dark = process.argv.includes('--dark'), desk = process.argv.includes('--desktop');
const ctx = await b.newContext(desk ? { viewport: { width: 1280, height: 800 } } : { ...devices['iPhone 14'] });
await installMockApi(ctx, buildMockDb()); await initSession(ctx, makeSession(), dark ? { theme: 'dark' } : {});
const p = await ctx.newPage(); await p.goto(srv.url + '/'); await p.waitForSelector('.page .card'); await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.txlist tbody tr.swipe-row'); await p.waitForTimeout(500);
const row = '.txlist tbody tr.swipe-row >> nth=3';
await p.$eval(row, (e) => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(400);
const r = await (await p.$(row)).boundingBox(); const y = r.y + r.height / 2, x0 = r.x + r.width / 2;
const tag = (dark ? 'dark-' : '') + (desk ? 'desk-' : '');
const clip = { x: 0, y: Math.max(0, r.y - 90), width: desk ? 1280 : 390, height: r.height + 180 };
if (desk) {
  await p.mouse.move(x0, y); await p.mouse.down(); for (let i = 1; i <= 4; i++) await p.mouse.move(x0 - i * 15, y);
  await p.screenshot({ path: `/tmp/sw-${tag}mid.png`, clip }); for (let i = 5; i <= 8; i++) await p.mouse.move(x0 - i * 15, y); await p.mouse.up();
} else {
  const cdp = await ctx.newCDPSession(p);
  const touch = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', x0); for (let i = 1; i <= 4; i++) { await touch('touchMove', x0 + i * 12); await p.waitForTimeout(16); }
  await p.screenshot({ path: `/tmp/sw-${tag}mid.png`, clip });
  for (let i = 5; i <= 9; i++) { await touch('touchMove', x0 + i * 14); await p.waitForTimeout(16); } await touch('touchEnd', x0 + 126);
}
await p.waitForTimeout(500); await p.screenshot({ path: `/tmp/sw-${tag}open.png`, clip });
await p.mouse.click(desk ? 1200 : 380, 20); await p.waitForTimeout(600); await p.screenshot({ path: `/tmp/sw-${tag}closed.png`, clip });
console.log(await p.$eval(row, (e) => JSON.stringify({ cls: e.className, sx: e.style.getPropertyValue('--sx'), bg: getComputedStyle(e).backgroundColor, td: getComputedStyle(e.querySelector('td')).backgroundColor, del: [...e.querySelectorAll('.swipe-del')].map((d) => getComputedStyle(d).display + '/' + d.getBoundingClientRect().width) })));
await b.close(); srv.close();
