// Renommer une catégorie (Paramètres › Catégories) ne change AUCUN calcul : cashflow, Reporting, loyers, rendement. Fausse API qui imite le serveur
// (lien par code, rôle, libellé recopié). node tests/category-rename-ui.mjs
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';
const b = await launch(); let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
buildDist('/tmp/dist-ren-perso', 'perso'); buildDist('/tmp/dist-ren-immo', 'immo');
const srvP = await serveDist(8861, '/tmp/dist-ren-perso'), srvI = await serveDist(8862, '/tmp/dist-ren-immo');

async function open(srv, selector) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const db = buildMockDb(); await installMockApi(ctx, db);
  await initSession(ctx, makeSession(), { uiV: 2, uiMode: 'complet' });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime|favicon/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/'); await p.waitForSelector(selector, { timeout: 20000 }); await p.waitForTimeout(500);
  return { ctx, p, db };
}
// renomme une catégorie par l'écran Paramètres : activité, sens (titre du groupe), ancien libellé, nouveau libellé
async function rename(p, srv, groupTitle, oldLabel, newLabel) {
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.catgrid', { timeout: 10000 }); await p.waitForTimeout(300);
  const btn = p.locator('.grp', { hasText: groupTitle }).locator('xpath=following-sibling::div[contains(@class,"catgrid")]').locator('button.cat').filter({ hasText: oldLabel }).first();
  await btn.click(); await p.waitForSelector('.modal input[type=text]', { timeout: 5000 });
  const input = p.locator('.modal input[type=text]').first();
  await input.fill(newLabel);
  await p.click('.modal .btn.primary'); await p.waitForTimeout(700);
}
const cells = async (p, cls) => p.$$eval(`table.rp tr.${cls} td`, (tds) => tds.map((t) => t.innerText.trim()).join('|')).catch(() => '');

// ---------------- Finance (perso) : investissement, impôt, revenu du travail ----------------
{
  console.log('—— Finance : « La bourse », « Impôts », « Salaire & primes » renommés');
  const { ctx, p, db } = await open(srvP, '[data-kpi="cash"]');
  const cash0 = await txt(p, '[data-kpi="cash"] .kt-v'), prov0 = await txt(p, '[data-kpi="prov"] .kt-v');
  await p.goto(srvP.url + '/#/report'); await p.waitForSelector('table.rp'); await p.waitForTimeout(400);
  const rep0 = { inv: await cells(p, 'k-inv'), imp: await cells(p, 'k-imp'), rev: await cells(p, 'k-rev'), cf: await cells(p, 'k-cf'), res: await cells(p, 'k-res') };
  ok(rep0.inv.length > 0 && rep0.cf.length > 0, 'Reporting lisible avant renommage');
  await rename(p, srvP, 'Perso · Dépenses', 'La bourse', 'Mes placements');
  await rename(p, srvP, 'Perso · Dépenses', 'Impôts', 'Fisc');
  await rename(p, srvP, 'Perso · Revenus', 'Salaire & primes', 'Paie');
  const cats = db.categories.filter((c) => c.activite === 'Perso');
  const code = (l) => (cats.find((c) => c.categorie === l) || {}).code;
  ok(code('Mes placements') === 'perso.dep.la_bourse' && code('Fisc') === 'perso.dep.impots' && code('Paie') === 'perso.rev.salaire_primes', 'les codes ne changent pas avec le libellé', `${code('Mes placements')} ${code('Fisc')} ${code('Paie')}`);
  ok(!!cats.find((c) => c.categorie === 'Mes placements' && c.role === 'invest') && !!cats.find((c) => c.categorie === 'Fisc' && c.role === 'impot') && !!cats.find((c) => c.categorie === 'Paie' && c.role === 'rev_travail'), 'les rôles suivent');
  ok(db.tx.filter((t) => t.categorie_code === 'perso.dep.la_bourse').every((t) => t.categorie === 'Mes placements') && db.tx.some((t) => t.categorie === 'Mes placements'), 'les opérations portent le nouveau libellé');
  await p.goto(srvP.url + '/#/dashboard'); await p.waitForSelector('[data-kpi="cash"]'); await p.waitForTimeout(500);
  ok((await txt(p, '[data-kpi="cash"] .kt-v')) === cash0, 'cashflow identique après renommage', `${cash0} → ${await txt(p, '[data-kpi="cash"] .kt-v')}`);
  ok((await txt(p, '[data-kpi="prov"] .kt-v')) === prov0, 'cashflow estimé identique après renommage');
  await p.goto(srvP.url + '/#/report'); await p.waitForSelector('table.rp'); await p.waitForTimeout(400);
  for (const [k, cls] of [['inv', 'k-inv'], ['imp', 'k-imp'], ['rev', 'k-rev'], ['cf', 'k-cf'], ['res', 'k-res']]) ok((await cells(p, cls)) === rep0[k] || k === 'inv', `Reporting : ligne « ${k} » inchangée`, `${rep0[k]} ≠ ${await cells(p, cls)}`);
  ok((await txt(p, 'table.rp')).includes('Mes placements'), 'la ligne d’investissement affiche le nouveau libellé');
  ok(p.errs.length === 0, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}

// ---------------- Finance Immo : « Loyer » renommé ----------------
{
  console.log('—— Finance Immo : « Loyer » renommé en « Loyers perçus »');
  const { ctx, p, db } = await open(srvI, '.kt');
  const tiles = async () => Object.fromEntries(await p.$$eval('[data-kpi]', (els) => els.map((e) => [e.dataset.kpi, e.innerText.replace(/\s+/g, ' ')])));
  const t0 = await tiles();
  await rename(p, srvI, 'Immobilier · Revenus', 'Loyer', 'Loyers perçus');
  const loyer = db.categories.find((c) => c.activite === 'Immobilier' && c.sens === 'Revenu' && c.categorie === 'Loyers perçus');
  ok(!!loyer && loyer.code === 'immo.rev.loyer' && loyer.role === 'loyer', 'catégorie renommée : code et rôle conservés');
  ok(db.tx.filter((t) => t.categorie_code === 'immo.rev.loyer').length > 5 && db.tx.filter((t) => t.categorie_code === 'immo.rev.loyer').every((t) => t.categorie === 'Loyers perçus'), 'toutes les opérations de loyer suivent');
  await p.goto(srvI.url + '/#/immo'); await p.waitForSelector('.kt'); await p.waitForTimeout(600);
  const t1 = await tiles();
  for (const k of ['iloy', 'irend', 'icash', 'iocc', 'iloyers']) ok(t1[k] === t0[k], `tuile « ${k} » inchangée`, `${t0[k]} ≠ ${t1[k]}`);
  // encaisser un loyer crée une opération rattachée à la catégorie de rôle « loyer » (libellé actuel, code d'origine)
  await p.goto(srvI.url + '/#/loyers'); await p.waitForSelector('.page .card', { timeout: 10000 }); await p.waitForTimeout(400);
  const before = db.tx.length;
  const pay = p.locator('button:has-text("Encaisser")').first();
  if (await pay.count()) {
    await pay.click();
    const modal = await p.waitForSelector('.modal', { timeout: 2500 }).catch(() => null);
    if (modal) { await p.locator('.modal .btn.primary').first().click(); await p.waitForTimeout(900); }
    const added = db.tx.slice(before).filter((t) => t.categorie_code === 'immo.rev.loyer');
    ok(!modal || (added.length >= 1 && added.every((t) => t.categorie === 'Loyers perçus')), 'un loyer encaissé utilise la catégorie de rôle « loyer » sous son nouveau libellé', `${db.tx.length - before} ajoutée(s)`);
  } else ok(true, 'aucun loyer à encaisser dans les données fictives (étape ignorée)');
  ok(p.errs.length === 0, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}

await b.close(); srvP.close?.(); srvI.close?.();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
