// Page Bourse de Finance (tuiles + fiches), fausse API. node tests/bourse-ui.mjs
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

const b = await launch();
let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const vis = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => e.offsetParent !== null).length);
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const digits = (s) => (String(s).match(/\d/g) || []).join('');
const dist = '/tmp/dist-bourse-ui'; buildDist(dist, 'perso');
const srv = await serveDist(8841, dist);

async function open(dev, { dividend = false, empty = false, prefs = {} } = {}) {
  const ctx = await b.newContext(dev); const db = buildMockDb();
  if (dividend) db.ordres.push({ ...db.ordres[0], id: crypto.randomUUID(), sens: 'Dividende', quantite: 0, prix: 36, frais: 0, date: new Date().toISOString().slice(0, 10) });
  if (empty) db.ordres = [];
  await installMockApi(ctx, db);
  await initSession(ctx, makeSession(), { uiV: 2, activity: 'Perso', ...prefs });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime|favicon/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/#/bourse'); await p.waitForSelector('.page .card', { timeout: 20000 }); await p.waitForTimeout(700);
  return { ctx, p };
}
const closeSheet = async (p) => { for (let i = 0; i < 6 && await p.$('.dt'); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(120); } };
const sheet = async (p, k) => { await p.click(`[data-kpi="${k}"]`); await p.waitForSelector('.dt'); await p.waitForTimeout(350); };

{
  console.log('—— Ordinateur');
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, { dividend: true });
  ok((await txt(p, '.top h1')).startsWith('Bourse'), 'titre « Bourse »');
  const tiles = await p.$$eval('[data-kpi]', (els) => els.map((e) => e.dataset.kpi));
  ok(['bval', 'blat', 'bday', 'broi', 'bdiv'].every((k) => tiles.includes(k)), 'tuiles : valeur, plus-value, aujourd’hui, ROI, dividendes', tiles.join());
  const page = await txt(p, '.page');
  ok(await vis(p, '.chartctl') === 0 && await vis(p, '.advtoggle') === 0 && await vis(p, '.seg') === 0 && !/Aires|Évolution|Répartition|Performance par titre|Frais et fiscalité/.test(page), 'aucun sélecteur Aire / Évolution / Barres ni texte d’analyse sur la page');
  ok((await p.$$eval('.page .btn', (e) => e.filter((x) => x.offsetParent && !x.closest('.cardtools')).length)) === 2 && /Actualiser/.test(page) && /Ajouter un ordre/.test(page), 'deux boutons seulement : Actualiser, Ajouter un ordre', await p.$$eval('.page .btn', (e) => e.map((x) => x.innerText).join('|')));
  ok(/Alphabet/.test(page) && await vis(p, '.bt .dt-row') === 5 && /Historique des ordres/.test(page), 'Mes titres (4) + Historique des ordres', page.slice(0, 80));
  ok(/sans cours/.test(page), 'titre sans cours signalé en une ligne discrète');
  // fiches
  for (const [k, title] of [['bval', 'Valeur du portefeuille'], ['blat', 'Plus-value latente'], ['bday', 'Aujourd’hui'], ['broi', 'ROI global'], ['bdiv', 'Dividendes']]) {
    await sheet(p, k); ok((await txt(p, '.dt-ttl h2')) === title && (await txt(p, '.dt-body')).trim().length > 40, `fiche « ${title} »`);
    await closeSheet(p); ok(!(await p.$('.dt')), `fiche « ${title} » : Échap la ferme`);
  }
  // valeur : répartition changeable dans la fiche, somme = total
  await sheet(p, 'bval');
  const total = Number(digits(await txt(p, '.dt-ha')));
  let parts = await p.$$eval('.dt-alloc .dt-row .dt-rr b', (els) => els.map((e) => Number(e.innerText.replace(/[^\d]/g, ''))));
  ok(await vis(p, '.dt-alloc svg') >= 1 && parts.length === 4 && Math.abs(parts.reduce((a, c) => a + c, 0) - total) <= 2, 'valeur : anneau + 4 lignes par titre dont la somme = valeur', `${parts.join('+')} vs ${total}`);
  ok(await p.$$eval('.dt .chart svg', (e) => e.length) >= 1, 'valeur : évolution 12 mois');
  await p.click('.dt .seg button >> text=Secteur'); await p.waitForTimeout(350);
  parts = await p.$$eval('.dt-alloc .dt-row .dt-rr b', (els) => els.map((e) => Number(e.innerText.replace(/[^\d]/g, ''))));
  ok(parts.length >= 2 && Math.abs(parts.reduce((a, c) => a + c, 0) - total) <= 2 && /Technologie/.test(await txt(p, '.dt-alloc')), 'répartition par secteur (puce dans la fiche)');
  await p.click('.dt .seg button >> text=Titre'); await p.waitForTimeout(300);
  await p.click('.dt-alloc .dt-row >> nth=0'); await p.waitForSelector('.modal:not(.sheet)'); await p.waitForTimeout(300);
  ok(/simuler une vente/i.test(await txt(p, '.modal:not(.sheet)')), 'un titre ouvre son détail + simulation de vente');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(await p.$('.dt') !== null, 'Échap ferme la modale, pas la fiche'); await closeSheet(p);
  // plus-value
  await sheet(p, 'blat');
  ok(/Impôt estimé si tout est vendu/.test(await txt(p, '.dt-body')) && await vis(p, '.dt-row') >= 4, 'plus-value : par titre + estimation fiscale');
  await closeSheet(p);
  // jour
  await sheet(p, 'bday'); ok(/En hausse/.test(await txt(p, '.dt-body')), 'aujourd’hui : titres en hausse'); await closeSheet(p);
  // ROI
  await sheet(p, 'broi'); const rt = await txt(p, '.dt-body');
  ok(/Plus-value latente/.test(rt) && /Dividendes reçus/.test(rt) && /non annualisé|pas annualisé/.test(rt), 'ROI : décomposition + précision « non annualisé »'); await closeSheet(p);
  // dividendes
  await sheet(p, 'bdiv');
  ok(/36/.test(await txt(p, '.dt-ha')) && await vis(p, '.dt .chart svg') === 1 && /Par titre/.test(await txt(p, '.dt-body')), 'dividendes : total, 12 mois, par titre');
  await closeSheet(p);
  // ordres
  await p.click('.bt > .dt-row:last-child'); await p.waitForSelector('.dt'); await p.waitForTimeout(300);
  const nOrd = await vis(p, '.dt-op');
  ok((await txt(p, '.dt-ttl h2')) === 'Historique des ordres' && nOrd === 5, 'historique des ordres', String(nOrd));
  await p.click('.dt-op >> nth=0'); await p.waitForSelector('.modal:not(.sheet)'); await p.waitForTimeout(300);
  ok(/Modifier l’ordre/.test(await txt(p, '.modal:not(.sheet)')), 'un ordre s’ouvre pour modification');
  await p.keyboard.press('Escape'); await p.waitForTimeout(250); await closeSheet(p);
  // ajouter un ordre
  await p.click('.bh .btn.primary'); await p.waitForSelector('.modal'); ok(/Nouvel ordre de bourse/.test(await txt(p, '.modal')), '« Ajouter un ordre » ouvre la saisie'); await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  // masquage
  await p.click('.top-eye'); await p.waitForTimeout(300); await sheet(p, 'blat');
  ok(!/\d[\d\s  ]*€/.test(await txt(p, '.dt-body')), 'mode présentation : aucun montant lisible dans la fiche'); await closeSheet(p); await p.click('.top-eye');
  // courbes via réglage
  await p.evaluate(() => { const k = 'cockpit.prefs.v1'; const o = JSON.parse(localStorage.getItem(k) || '{}'); o.chartType = 'line'; localStorage.setItem(k, JSON.stringify(o)); });
  await p.reload(); await p.waitForSelector('.kt'); await p.waitForTimeout(500); await sheet(p, 'bdiv');
  ok(await p.$$eval('.dt .chart svg path[stroke-linejoin="round"]', (e) => e.length) >= 1, 'le type de graphique suit le réglage (courbes)'); await closeSheet(p);
  ok(p.errs.length === 0, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
{
  console.log('—— Aucun ordre');
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, { empty: true });
  ok(/Ajouter un ordre/.test(await txt(p, '.page')) && await vis(p, '.kt') === 0, 'état vide : un seul bouton « Ajouter un ordre »');
  ok(p.errs.length === 0, 'état vide : aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
{
  console.log('—— iPhone');
  const { ctx, p } = await open(devices['iPhone 14']);
  const pos = await p.$$eval('[data-kpi]', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.kpi, Math.round(r.top), Math.round(r.left)]; }));
  const m = Object.fromEntries(pos.map(([k, t, l]) => [k, { t, l }]));
  ok(m.bval.t === m.blat.t && m.bday.t === m.broi.t && m.bval.l < m.blat.l, 'tuiles en 2 colonnes', JSON.stringify(m));
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'aucun débordement horizontal');
  await p.click('[data-kpi="bval"]'); await p.waitForSelector('.dt'); await p.waitForTimeout(400);
  const box = await p.$eval('.modal.sheet', (e) => { const r = e.getBoundingClientRect(); return Math.round(r.height / window.innerHeight * 100); });
  ok(box >= 88, 'fiche : feuille plein écran', String(box)); await closeSheet(p);
  ok(p.errs.length === 0, 'iPhone : aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
{
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, { prefs: { theme: 'dark' } });
  await sheet(p, 'bval'); await closeSheet(p); await sheet(p, 'broi'); await closeSheet(p);
  ok(p.errs.length === 0, 'sombre : aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
