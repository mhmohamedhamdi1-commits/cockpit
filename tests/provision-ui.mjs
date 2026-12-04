// Cashflow estimé (Provision) + cashflow cible : tuile, fiche, alerte, simulation dans le formulaire, réglage. Fausse API.
// node tests/provision-ui.mjs
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

const b = await launch();
let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const dist = '/tmp/dist-prov-ui'; buildDist(dist, 'perso');
const srv = await serveDist(8832, dist);
const iso = (d) => d.toISOString().slice(0, 10);
const inDays = (k) => iso(new Date(Date.now() + k * 864e5));

async function open(dev, { cible, future = [], noFuture = false } = {}) {
  const ctx = await b.newContext(dev); const db = buildMockDb();
  if (noFuture) db.tx = db.tx.filter((t) => t.date <= inDays(0));   // les données fictives contiennent déjà des opérations à venir
  const base = db.tx.find((t) => t.activite === 'Perso' && t.sens === 'Dépense');
  for (const [k, sens, categorie, m, libelle] of future) db.tx.push({ ...base, categorie_code: null, id: crypto.randomUUID(), date: inDays(k), periode: inDays(k).slice(0, 7), sens, categorie, libelle, nature: 'Courant', montant: m, montant_eur: m, devise: 'EUR', taux: 1, projet_id: null });
  if (cible != null) db.params.push({ ...db.params[0], id: crypto.randomUUID(), cle: 'cashflow_cible', valeur: String(cible) });
  await installMockApi(ctx, db);
  await initSession(ctx, makeSession(), { uiV: 2, activity: 'Perso' });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime|favicon/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.kt', { timeout: 20000 }); await p.waitForTimeout(500);
  return { ctx, p, db };
}
const closeSheet = async (p) => { for (let i = 0; i < 6 && await p.$('.dt'); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(120); } };

// ---- 1. sans opération future : la provision égale le calculé, invitation à prévoir
{
  console.log('—— Sans opération future');
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, { noFuture: true });
  ok(await p.$('[data-kpi="prov"]') !== null, 'tuile « Cashflow estimé (Provision) » présente');
  const t = await txt(p, '[data-kpi="prov"]');
  ok(/Cashflow estimé \(Provision\)/.test(t) && /dépenses et revenus à venir/.test(t), 'invite à ajouter des opérations à venir', t);
  const calc = (await txt(p, '[data-kpi="cash"] .kt-v')).replace(/\D/g, ''), prov = (await txt(p, '[data-kpi="prov"] .kt-v')).replace(/\D/g, '');
  ok(calc === prov, 'sans futur : provision = cashflow', `${calc} vs ${prov}`);
  await p.click('[data-kpi="prov"]'); await p.waitForSelector('.dt'); await p.waitForTimeout(300);
  ok(/Prévoir une opération/.test(await txt(p, '.dt-body')) && /Fixe ton cashflow cible/.test(await txt(p, '.dt-body')), 'fiche : « Prévoir une opération » + « Fixe ton cashflow cible »');
  await p.click('.dt-budget.empty'); await p.waitForSelector('.modal:not(.sheet) input'); await p.fill('.modal:not(.sheet) input', '1500'); await p.click('.modal:not(.sheet) .btn.primary'); await p.waitForTimeout(700);
  ok(/Seuil atteint|Il manque/.test(await txt(p, '.dt-body')), 'cible enregistrée : « seuil atteint » ou « il manque »', await txt(p, '.dt-body'));
  await closeSheet(p);
  ok(/Seuil atteint|Manque/.test(await txt(p, '[data-kpi="cash"]')), 'tuile Cashflow : pastille du seuil');
  // simulation : une dépense datée dans le futur → verdict
  await p.goto(srv.url + '/#/ops?new=1'); await p.waitForSelector('.modal .amount', { timeout: 8000 }); await p.waitForTimeout(300);
  await p.fill('.modal .amount', '20'); await p.fill('.modal input[type=date]', inDays(5)); await p.waitForTimeout(300);
  const sim = await txt(p, '.sim');
  ok(/Ça passe/.test(sim) || /cible|passera/.test(sim), 'formulaire : verdict immédiat pour une dépense future', sim);
  await p.fill('.modal .amount', '999999'); await p.waitForTimeout(300);
  ok(/(passera|sera) à/.test(await txt(p, '.sim')) && await p.$eval('.sim', (e) => e.classList.contains('danger')), 'formulaire : « Ton cashflow passera à … » (rouge) pour une dépense trop grosse');
  await p.fill('.modal input[type=date]', inDays(-3)); await p.waitForTimeout(300);
  ok(await p.$eval('.sim', (e) => e.classList.contains('danger')), 'dépense du jour qui fait basculer : alerte aussi');
  await p.fill('.modal .amount', '5'); await p.waitForTimeout(300);
  ok(await p.$eval('.sim', (e) => e.style.display === 'none'), 'petite dépense passée : pas de bruit');
  ok(p.errs.length === 0, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}

// ---- 2. une grosse sortie à venir : alerte, tuile rouge, fiche
{
  console.log('—— Grosse dépense à venir');
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, { cible: 1000, future: [[6, 'Dépense', 'Loyer', 900, 'Loyer décembre'], [12, 'Dépense', 'Voyages', 500000, 'Voyage énorme'], [20, 'Revenu', 'Salaire & primes', 3000, 'Salaire']] });
  const tile = await txt(p, '[data-kpi="prov"]');
  ok(/Sous zéro le/.test(tile) && /point bas/.test(tile) && await p.$eval('[data-kpi="prov"]', (e) => e.classList.contains('danger')), 'tuile rouge : « Sous zéro le … » + point bas', tile);
  const dep = await txt(p, '[data-kpi="dep"] .kt-v'), res = await txt(p, '[data-kpi="res"] .kt-v');
  ok(!/500\s?000/.test(dep) && !/500\s?000/.test(res), 'Dépenses / Résultat net : seulement les vrais chiffres, pas la dépense future', `${dep} | ${res}`);
  const band = await txt(p, '[data-kpi="todo"]');
  ok(/passera à/.test(band), 'bandeau « À faire » : alerte de chute', band);
  await p.click('[data-kpi="todo"]'); await p.waitForSelector('.alerts'); await p.waitForTimeout(200);
  await p.click('.alerts .btn >> text=Voir'); await p.waitForSelector('.dt'); await p.waitForTimeout(400);
  const body = await txt(p, '.dt-body');
  ok(/Cashflow estimé \(Provision\)/.test(await txt(p, '.dt-ttl')) && /Il te manquera/.test(body), 'l\'alerte ouvre la fiche provision : « Il te manquera … »', body.slice(0, 160));
  ok(await p.$('.dt .chart svg') !== null && /Prochains mouvements/.test(body) && /Voyage énorme/.test(body) && /solde/.test(body), 'fiche : graphique en escalier + prochains mouvements avec solde');
  ok(/Comment il se calcule/.test(body) && /Opérations à venir/.test(body), 'fiche : calcul réel + à venir');
  await p.click('.dt-op, .dt-row:not(.static) >> nth=0').catch(() => {}); await p.waitForTimeout(300);
  const pop = await p.$('.modal:not(.sheet) .amount');
  ok(!!pop, 'toucher un mouvement ouvre l\'opération pour la modifier');
  ok(p.errs.length === 0, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}

// ---- 3. tout passe : vert, marge
{
  console.log('—— Dépenses prévues qui passent');
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, { cible: 100, future: [[4, 'Dépense', 'Loyer', 50, 'Petite dépense']] });
  const tile = await txt(p, '[data-kpi="prov"]');
  ok(/Marge/.test(tile) && !(await p.$eval('[data-kpi="prov"]', (e) => /danger|warn/.test(e.className))), 'tuile verte avec marge', tile);
  ok(!/passera/.test(await txt(p, '.page')), 'aucune alerte quand tout passe');
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  const st = await txt(p, '.page');
  ok(/Cashflow cible/.test(st) && /Cashflow prévu : prévenu/.test(st), 'paramètres : cashflow cible + notification');
  await ctx.close();
}

// ---- 4. iPhone
{
  console.log('—— iPhone');
  const { ctx, p } = await open({ ...devices['iPhone 14'] }, { cible: 1000, future: [[6, 'Dépense', 'Voyages', 500000, 'Voyage énorme']] });
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'aucun débordement horizontal');
  await p.click('[data-kpi="prov"]'); await p.waitForSelector('.dt'); await p.waitForTimeout(500);
  ok(await p.evaluate(() => { const s = document.querySelector('.dt'); return s.scrollWidth <= s.clientWidth + 1; }), 'fiche : tient dans l\'écran');
  await p.screenshot({ path: '/tmp/prov-iphone.png' });
  ok(p.errs.length === 0, 'iPhone : aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}

await b.close(); srv.close?.();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
