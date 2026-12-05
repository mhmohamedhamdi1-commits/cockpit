// Brique Vigie dans Finance (fausse API, données fictives). node tests/vigie-ui.mjs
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
  p.on('dialog', (d) => d.accept());
  await p.goto(srv.url + '/#/vigie'); await p.waitForSelector('.vg-tabs', { timeout: 20000 }); await p.waitForTimeout(600);
  return { ctx, p, db };
}
const tab = async (p, label) => { await p.click(`.vg-tabs button:has-text("${label}")`); await p.waitForTimeout(500); };

{
  console.log('—— Ordinateur');
  const { ctx, p, db } = await open({ viewport: { width: 1280, height: 900 } });
  ok((await txt(p, '.top h1')).startsWith('Vigie'), 'titre « Vigie »');
  ok(/Vigie propose, vous décidez/.test(await txt(p, '.vg-intro')) && /pas du temps réel/.test(await txt(p, '.vg-intro')), 'bandeau : principe + cours de clôture (pas du temps réel)');
  const nav = await p.$$eval('.side nav a', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
  ok(nav.includes('Vigie') && nav.includes('Bourse'), 'menu : entrée « Vigie » distincte de « Bourse »', nav.join(','));
  const page = await txt(p, '.page');
  ok(/À passer chez votre courtier \(1\)/.test(page) && /À ACHETER/.test(page) && /Ne pas acheter au-dessus/.test(page), 'ticket « À passer chez votre courtier » avec consignes');
  ok(/Propositions à décider \(1\)/.test(page) && /ACHAT 2 × AI\.PAR/.test(page) && /Informations d'achat/.test(page) && /Sortie si clôture sous/.test(page), 'proposition avec informations d’achat');
  ok(/Accepter \(je passe l'ordre moi-même\)/.test(page) && /Refuser/.test(page), 'boutons Accepter (je passe l’ordre moi-même) / Refuser');
  // Acceptation (confirmation explicite)
  await p.click('button:has-text("Accepter (je passe")'); await p.waitForSelector('.modal, dialog, [role=dialog]', { timeout: 5000 }).catch(() => {});
  await p.click('button:has-text("J\'accepte")').catch(() => {}); await p.waitForTimeout(900);
  ok(db.vigie_orders.find((o) => o.id === 'o-prop').status === 'approuve' && (db.vigieCalls || []).includes('accepter'), 'acceptation envoyée à la fonction (aucun courtier)', JSON.stringify(db.vigieCalls));
  ok(/À passer chez votre courtier \(2\)/.test(await txt(p, '.page')), 'la proposition acceptée devient un ticket');
  // Saisie d'exécution sur le ticket TTE
  const t = await p.$('.vg-ticket:has-text("TTE.PAR")');
  const ins = await t.$$('input');
  await ins[0].fill('4'); await ins[1].fill('80.10'); await ins[2].fill('1.5');
  await (await t.$('button:has-text("Enregistrer l\'exécution")')).click(); await p.waitForTimeout(900);
  const tte = db.vigie_orders.find((o) => o.id === 'o-ticket');
  ok(tte.status === 'partiel' && Number(tte.filled_qty) === 4, 'exécution partielle saisie (4 sur 10)', `${tte.status} ${tte.filled_qty}`);
  // Synthèse
  await tab(p, 'Synthèse');
  const syn = await txt(p, '.page');
  ok(/Valeur du portefeuille/.test(syn) && /Apports nets/.test(syn) && /ce n'est pas un gain/.test(syn) && /Gain hors apports/.test(syn), 'synthèse : valeur, apports (≠ gain), gain hors apports');
  ok(await p.$('.vg-chart svg') !== null, 'courbe valeur / apports dessinée');
  ok(/Performance par période/.test(syn) && /TWR/.test(syn), 'performance par période (TWR expliqué)');
  // Positions
  await tab(p, 'Positions');
  const pos = await txt(p, '.page');
  ok(/CW8\.PAR/.test(pos) && /TTE\.PAR/.test(pos) && /Répartition/.test(pos) && /Comparer avec mon relevé/.test(pos), 'positions, répartition, comparaison avec le relevé');
  // Opérations
  await tab(p, 'Opérations');
  const ops = await txt(p, '.page');
  ok(/Saisir une opération faite chez votre courtier/.test(ops) && /Historique des ordres/.test(ops) && /Ordres \(CSV\)/.test(ops), 'opérations : saisie directe, historique, export CSV');
  // Analyse
  await tab(p, 'Analyse'); await p.waitForTimeout(400);
  const an = await txt(p, '.page');
  ok(/Ma liste de suivi/.test(an) && /Synthèse de décision/.test(an) && /Time Machine/.test(an), 'analyse : liste de suivi, synthèse de décision, Time Machine');
  ok(await p.$('.vg-chart svg') !== null, 'graphique de cours dessiné');
  await p.fill('.vg-wide', 'Dassault'); await p.click('button:has-text("Rechercher")'); await p.waitForTimeout(500);
  ok(/DSY\.PAR/.test(await txt(p, '.page')) && /levier/.test(await txt(p, '.page')), 'recherche : résultat ajoutable + ETF à levier refusé');
  // Réglages
  await tab(p, 'Réglages');
  const rg = await txt(p, '.page');
  ok(/Limites de risque/.test(rg) && /Frais de votre courtier/.test(rg) && /indépendante du reste de Finance/.test(rg), 'réglages : limites, frais, indépendance expliquée');
  await p.screenshot({ path: '/tmp/vigie-d.png', fullPage: true });
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
{
  console.log('—— iPhone');
  const { ctx, p } = await open(devices['iPhone 14']);
  await p.screenshot({ path: '/tmp/vigie-m.png', fullPage: true });
  const w = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok(w, 'pas de débordement horizontal sur iPhone');
  await p.click('.tabbar > *:last-child'); await p.waitForTimeout(500);
  ok(/Vigie/.test(await txt(p, 'body')), 'iPhone : Vigie accessible depuis « Plus »');
  ok(!p.errs.length, 'iPhone : aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
