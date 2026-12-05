// Facture locataire (Finance Immo) : formulaire, total, rappel du mois précédent, image PNG générée. Fausse API. node tests/facture-ui.mjs
import fs from 'node:fs';
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';
const b = await launch(); let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
buildDist('/tmp/dist-facture-ui', 'immo'); const srv = await serveDist(8853, '/tmp/dist-facture-ui');
async function open(dev, prefs = {}) {
  const ctx = await b.newContext({ ...dev, permissions: ['clipboard-read', 'clipboard-write'] }); await installMockApi(ctx, buildMockDb()); await initSession(ctx, makeSession(), { uiV: 2, ...prefs });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime|favicon/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/#/finances'); await p.waitForSelector('[data-facture-btn]', { timeout: 20000 }); await p.waitForTimeout(400);
  return { ctx, p };
}
const val = (p, i) => p.$$eval('.modal input[type=number]', (els, i) => els[i].value, i);
const fill = async (p, i, v) => { const el = (await p.$$('.modal input[type=number]'))[i]; await el.fill(String(v)); };

{
  console.log('—— Ordinateur');
  const { ctx, p } = await open({ viewport: { width: 1280, height: 1000 } });
  await p.click('[data-facture-btn] >> nth=0'); await p.waitForSelector('.modal input[type=number]');
  // ordre des champs : loyer, eau, électricité, ménage, minuterie
  const [loyer, eau, elec, menage, minut] = [await val(p, 0), await val(p, 1), await val(p, 2), await val(p, 3), await val(p, 4)];
  const rentCell = (await txt(p, 'tbody tr:has([data-facture-btn]) td.r.num')).split('MAD')[0].replace(/\D/g, '');
  ok(loyer === rentCell && +loyer > 0, 'loyer repris de la fiche du locataire', `${loyer} / tableau ${rentCell}`);
  ok(eau === '' && elec === '', 'eau et électricité vides (à saisir)');
  ok(menage === '25' && minut === '5', 'ménage 25 et minuterie 5 par défaut', `${menage}/${minut}`);
  const fmt = (x) => { const [i, d] = x.toFixed(2).split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (d === '00' ? '' : ',' + d) + ' MAD'; };
  const totalTxt = () => txt(p, '.modal .body b.num');
  ok((await totalTxt()) === fmt(+loyer + 30), 'total initial = loyer + 25 + 5', await totalTxt());
  await fill(p, 1, 40); await fill(p, 2, '120.5');
  ok((await totalTxt()) === fmt(+loyer + 40 + 120.5 + 30), 'total recalculé en direct (loyer+40+120,5+25+5)', await totalTxt());
  ok(/Aucune saisie précédente/.test(await txt(p, '.modal')), 'pas de rappel au premier mois');
  await p.click('[data-act="valider"]'); await p.waitForSelector('[data-facture="img"]'); await p.waitForTimeout(300);
  const dims = await p.$eval('[data-facture="img"]', (i) => new Promise((r) => (i.complete ? r([i.naturalWidth, i.naturalHeight]) : (i.onload = () => r([i.naturalWidth, i.naturalHeight])))));
  ok(dims[0] === 2160 && dims[1] > 2000, 'image PNG générée (2160 px de large)', dims.join('x'));
  const png = await p.$eval('[data-facture="img"]', async (i) => { const r = await fetch(i.src); const buf = new Uint8Array(await r.arrayBuffer()); return Array.from(buf.slice(0, 8)); });
  ok(png.join() === '137,80,78,71,13,10,26,10', 'signature PNG valide');
  await p.$eval('[data-facture="img"]', async (i) => { window.__b64 = await new Promise(async (r) => { const bl = await (await fetch(i.src)).blob(); const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(bl); }); });
  fs.writeFileSync('/tmp/facture-test.png', Buffer.from((await p.evaluate(() => window.__b64)).split(',')[1], 'base64'));
  ok(await p.$('[data-act="whatsapp"]') !== null && await p.$('[data-act="telecharger"]') !== null, 'boutons WhatsApp et Télécharger');
  // WhatsApp sur ordinateur : image copiée + conversation ouverte (numéro de la fiche)
  const popup = ctx.waitForEvent('page', { timeout: 4000 }).catch(() => null);
  await p.click('[data-act="whatsapp"]'); const pop = await popup;
  const copied = await p.evaluate(async () => { try { const it = await navigator.clipboard.read(); return it[0].types.join(); } catch (e) { return 'ERR ' + e.message; } });
  ok(/image\/png/.test(copied), 'image copiée dans le presse-papiers', copied);
  ok(pop && /(wa\.me\/|whatsapp\.com\/send.*phone=)\d{8,}/.test(pop.url()), 'conversation WhatsApp du locataire ouverte', pop ? pop.url() : 'aucune fenêtre');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // mois suivant : rappel de l'ancienne saisie
  await p.click('[data-facture-btn] >> nth=0'); await p.waitForSelector('.modal input[type=month]');
  const nextMonth = await p.$eval('.modal input[type=month]', (e) => { const [y, m] = e.value.split('-').map(Number); const d = new Date(y, m, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  await p.$eval('.modal input[type=month]', (e, v) => { e.value = v; e.dispatchEvent(new Event('change')); }, nextMonth);
  await p.waitForTimeout(200);
  const modalTxt = await txt(p, '.modal');
  ok(/40 MAD/.test(modalTxt) && /120,50 MAD/.test(modalTxt), 'mois suivant : rappel eau 40 et électricité 120,50', modalTxt.replace(/\n/g, ' ').slice(0, 300));
  await p.click('.modal .hint button >> nth=0'); await p.waitForTimeout(100);
  ok(await val(p, 1) === '40', '« Reprendre » remet l’ancienne saisie dans le champ');
  ok(await val(p, 3) === '25' && await val(p, 4) === '5', 'ménage / minuterie repartent à 25 / 5');
  // revalider le premier mois : ses valeurs sont rechargées, pas de doublon
  ok(p.errs.length === 0, 'aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
{
  console.log('—— iPhone');
  const { ctx, p } = await open(devices['iPhone 14']);
  await p.click('[data-facture-btn] >> nth=0'); await p.waitForSelector('.modal input[type=number]');
  const box = await p.$eval('.modal', (e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), ww: innerWidth, over: e.scrollWidth > e.clientWidth + 1 }; });
  ok(box.w <= box.ww && !box.over, 'formulaire sans débordement', JSON.stringify(box));
  await fill(p, 1, 50); await fill(p, 2, 100);
  await p.click('[data-act="valider"]'); await p.waitForSelector('[data-facture="img"]');
  ok(/Appuie sur « WhatsApp »/.test(await txt(p, '.modal')), 'consigne tactile (partage natif)');
  await p.screenshot({ path: '/tmp/facture-iphone.png' });
  ok(p.errs.length === 0, 'iPhone : aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
await b.close(); srv.close(); console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
