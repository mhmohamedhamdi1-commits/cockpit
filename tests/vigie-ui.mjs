// Brique Vigie « marché en direct » dans Finance (fausse API, données fictives). node tests/vigie-ui.mjs
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

const b = await launch();
let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const dist = '/tmp/dist-vigie-ui'; buildDist(dist, 'perso');
const srv = await serveDist(8851, dist);

async function open(dev) {
  const ctx = await b.newContext(dev); const db = buildMockDb();
  await installMockApi(ctx, db);
  await initSession(ctx, makeSession(), { uiV: 2, activity: 'Perso' });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime|favicon/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/#/vigie'); await p.waitForSelector('.vg-tabs', { timeout: 20000 }); await p.waitForTimeout(1200);
  return { ctx, p, db };
}
const tab = async (p, label) => { await p.click(`.vg-tabs button:has-text("${label}")`); await p.waitForTimeout(600); };
const confirm = async (p, label) => { await p.waitForSelector(`button:has-text("${label}")`, { timeout: 5000 }); const btns = await p.$$(`button:has-text("${label}")`); await btns.at(-1).click(); await p.waitForTimeout(900); };

{
  console.log('—— Ordinateur');
  const { ctx, p, db } = await open({ viewport: { width: 1280, height: 900 } });
  ok((await txt(p, '.top h1')).startsWith('Vigie'), 'titre « Vigie »');
  const intro = await txt(p, '.vg-intro');
  ok(/analyse tout le marché mondial toutes les 5 minutes/.test(intro) && /2800 actions/.test(intro) && /Marché US : favorable/.test(intro), 'bandeau : balayage automatique, univers, contexte de marché', intro.slice(0, 160));
  ok(!/Mettre à jour les cours|liste de suivi/i.test(await txt(p, '.page')), 'aucune liste de suivi ni bouton de mise à jour à actionner');
  const page = await txt(p, '.page');
  ok(/À vendre ou alléger \(1\)/.test(page) && /Actions américaines \(1\)/.test(page) && /Reste du monde \(1\)/.test(page) && page.indexOf('À vendre') < page.indexOf('Actions américaines') && page.indexOf('Actions américaines') < page.indexOf('Reste du monde'), 'sections : à vendre, actions américaines, reste du monde');
  ok(/82\s*\/100 · Élevée/.test(page) && /58\s*\/100 · Moyenne/.test(page) && /pas une probabilité de gain/.test(page), 'indice de confiance /100 + libellé sur chaque proposition');
  ok(/Franchit son plus haut annuel avec du volume, tendance haussière confirmée\./.test(page) && /réussite passée 83 % \(6 cas\)/.test(page), 'explication courte + facteurs de confiance');
  ok(/Entrée 140,00 \$ · stop 131,00 \$/.test(page) && /7 titre\(s\) ≈/.test(page), 'plan sur une ligne');
  ok(!/George & Hwang/.test(page), 'détails (méthodes, statistiques) repliés par défaut');
  await p.click('.vg-order:has-text("NVIDIA") summary'); await p.waitForTimeout(500);
  ok(/George & Hwang \(2004\)/.test(await txt(p, '.vg-order:has-text("NVIDIA")')) && await p.$('.vg-order:has-text("NVIDIA") .vg-chart svg') !== null, 'détails dépliés : méthode citée, statistique, graphique');
  await p.waitForFunction(() => document.querySelector('[data-live="NVDA"]')?.textContent.includes('140,14'), null, { timeout: 8000 }).catch(() => {});
  ok(/140,14 \$.*Temps réel/.test(await txt(p, '[data-live="NVDA"]')), 'cours en direct avec son statut (temps réel)', await txt(p, '[data-live="NVDA"]'));
  for (let k = 0; k < 20 && !(db.vigieCalls || []).includes('cours'); k++) await p.waitForTimeout(250);
  ok((db.vigieCalls || []).includes('cours'), 'cours rafraîchis automatiquement (sans clic)');
  // Valider l'achat de NVDA avec une quantité choisie
  const card = await p.$('.vg-order:has-text("NVIDIA")');
  const ins = await card.$$('.vg-validate input');
  await ins[0].fill('5'); await ins[1].fill('139.5');
  await (await card.$('button:has-text("Valider l\'achat")')).click(); await confirm(p, 'Valider l\'achat');
  const nv = db.vigie_orders.find((o) => o.id === 'o-buy');
  ok(nv.status === 'execute' && Number(nv.filled_qty) === 5 && db.vigie_fills.some((f) => f.symbol === 'NVDA' && f.qty === 5), 'achat validé avec la quantité saisie (5)', `${nv.status} ${nv.filled_qty}`);
  // Rejeter la vente
  await (await p.$('.vg-order:has-text("VENDRE") button:has-text("Rejeter")')).click(); await p.waitForTimeout(900);
  ok(db.vigie_orders.find((o) => o.id === 'o-sell').status === 'refuse', 'vente rejetée');
  await (await p.$('.vg-order:has-text("Bunzl") button:has-text("Rejeter")')).click(); await p.waitForTimeout(900);
  ok(/Aucune opportunité en attente/.test(await txt(p, '.page')), 'plus rien en attente');
  // Positions + saisie d'un titre détenu (symbole libre)
  await tab(p, 'Positions');
  ok(/NVDA/.test(await txt(p, '.page')) && /PRU \(devise\)/.test(await txt(p, '.page')), 'positions multi-devises (PRU en devise, valeur en €)');
  const f = await p.$$('.vg-card:has-text("Saisir un titre") input');
  await f[0].fill('AAPL'); await f[1].fill('3'); await f[2].fill('210');
  await p.click('.vg-card:has-text("Saisir un titre") button:has-text("Enregistrer")'); await p.waitForTimeout(900);
  ok(db.vigie_fills.some((x) => x.symbol === 'AAPL'), 'titre déjà détenu saisi par son symbole (AAPL)');
  await tab(p, 'Synthèse'); await p.waitForTimeout(800);
  const syn = await txt(p, '.page');
  ok(/Apports nets/.test(syn) && /ce n'est pas un gain/.test(syn) && /TWR/.test(syn), 'synthèse : apports ≠ gains, TWR');
  await tab(p, 'Historique');
  ok(/Validée/.test(await txt(p, '.page')) && /Rejetée/.test(await txt(p, '.page')), 'historique : validée / rejetée');
  await tab(p, 'Marché et méthodes');
  const mk = await txt(p, '.page');
  ok(/Contexte de marché/.test(mk) && /Jegadeesh & Titman/.test(mk) && /Bernard & Thomas/.test(mk) && /Balayages récents/.test(mk), 'marché : contexte, méthodes sourcées, balayages');
  await tab(p, 'Réglages');
  ok(/actions américaines/.test(await txt(p, '.page')) && /reste du monde/.test(await txt(p, '.page')) && /Japon/.test(await txt(p, '.page')), 'réglages : quotas US / reste du monde, marchés balayés');
  await p.screenshot({ path: '/tmp/vigie-d.png', fullPage: true });
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
{
  console.log('—— iPhone');
  const { ctx, p } = await open(devices['iPhone 14']);
  await p.screenshot({ path: '/tmp/vigie-m.png' });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'pas de débordement horizontal sur iPhone');
  ok(!p.errs.length, 'iPhone : aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
