// Finance Immo : accueil d'investisseur (tuiles, fiches, ROI, rendement…). Fausse API. node tests/immo-home-ui.mjs
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';
const b = await launch(); let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const vis = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => e.offsetParent !== null).length);
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const digits = (s) => (s.match(/\d/g) || []).join('');
buildDist('/tmp/dist-immo-ui', 'immo'); const srv = await serveDist(8851, '/tmp/dist-immo-ui');
async function open(dev, prefs = {}) {
  const ctx = await b.newContext(dev); await installMockApi(ctx, buildMockDb()); await initSession(ctx, makeSession(), { uiV: 2, ...prefs });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime|favicon/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.kt', { timeout: 20000 }); await p.waitForTimeout(500);
  return { ctx, p };
}
const closeSheet = async (p) => { for (let i = 0; i < 6 && await p.$('.dt'); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(120); } };
const sheet = async (p, k) => { await p.click(`[data-kpi="${k}"]`); await p.waitForSelector('.dt'); await p.waitForTimeout(350); };

{
  console.log('—— Ordinateur');
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } });
  ok((await txt(p, '.top h1')).startsWith('Bureau'), 'titre « Bureau »');
  const tiles = await p.$$eval('[data-kpi]', (els) => els.map((e) => e.dataset.kpi));
  ok(['ipat', 'icash', 'iloy', 'irend', 'iroi', 'iocc', 'imes', 'iloyers'].every((k) => tiles.includes(k)), 'tuiles : valeur nette, cash-flow, loyers, rendement, ROI, occupation, mesures clés', tiles.join());
  const page = await txt(p, '.page');
  ok(!/Suivi des loyers|Comptes entre associés|Analyses et recommandations/.test(page), 'plus de grille ni de texte d’analyse sur l’accueil');
  ok(/MAD/.test(page) && /≈/.test(page), 'montants en dirhams avec équivalent en euros');
  ok(await vis(p, '.hero-act') === 0 && await vis(p, '.advtoggle') === 0, 'aucun bouton superflu');
  ok(await vis(p, '.ih-lots .dt-row') === 8, '8 lots listés avec leur statut');
  ok((await txt(p, '.pcur')).length > 0 && await vis(p, '.pstep') === 2, 'période : mois en cours avec flèches');
  for (const [k, title] of [['ipat', 'Valeur nette'], ['icash', 'Cash-flow'], ['iloy', 'Loyers encaissés'], ['irend', 'Rendement net'], ['iroi', 'ROI sur mes apports'], ['iocc', 'Occupation'], ['imes', 'Mes mesures clés']]) {
    await sheet(p, k);
    ok((await txt(p, '.dt-ttl h2')) === title && (await txt(p, '.dt-body')).trim().length > 60, `fiche « ${title} »`);
    await closeSheet(p);
  }
  // cohérence tuile ↔ fiche
  const rend = await txt(p, '[data-kpi="irend"] .kt-v'); await sheet(p, 'irend');
  ok(digits(rend).slice(0, 2) === digits(await txt(p, '.dt-ha')).slice(0, 2), 'rendement net : tuile et fiche cohérentes', `${rend} / ${await txt(p, '.dt-ha')}`);
  const bd = await txt(p, '.dt-body'); ok(/Coût investi/.test(bd) && /Charges d’exploitation/.test(bd) && /Résultat net d’exploitation/.test(bd) && /Rendement brut = loyers/.test(bd), 'rendement : formule et composantes expliquées'); await closeSheet(p);
  await sheet(p, 'iroi'); const roi = await txt(p, '.dt-body');
  ok(/Mes apports en capital/.test(roi) && /Retraits déjà perçus/.test(roi) && /Valeur nette du bien/.test(roi) && /Cash-on-cash/.test(roi) && /Retour complet estimé/.test(roi), 'ROI : apports, retraits, valeur nette, cash-on-cash, retour sur capital'); await closeSheet(p);
  await sheet(p, 'imes'); const me = await txt(p, '.dt-body');
  ok(/Endettement/.test(me) && /Couverture de la dette/.test(me) && /Cash-on-cash/.test(me) && /Charges ÷ revenus/.test(me), 'mesures clés : endettement, couverture, cash-on-cash, charges');
  ok(/Comptes entre associés/.test(me) && /Capital récupéré/.test(me), 'mesures clés : associés et capital dans la fiche'); await closeSheet(p);
  // cash-flow → charges → opérations
  await sheet(p, 'icash');
  ok(await vis(p, '.dt-strip .dt-bar') === 12, 'cash-flow : frise 12 mois');
  const cats = await vis(p, '.dt .dt-list .dt-row:not(.static)');
  ok(cats >= 1, 'cash-flow : catégories de charges cliquables', String(cats));
  await p.click('.dt .dt-list .dt-row:not(.static) >> nth=0'); await p.waitForTimeout(300);
  ok(await vis(p, '.dt-back') === 1 && await vis(p, '.dt-op') >= 1, 'catégorie : liste des opérations');
  await p.click('.dt-op >> nth=0'); await p.waitForSelector('.modal:not(.sheet) input.amount'); await p.keyboard.press('Escape'); await p.waitForTimeout(250);
  ok(await p.$('.dt') !== null, 'une opération s’ouvre (modification) sans fermer la fiche');
  await closeSheet(p);
  // loyers → lot
  await sheet(p, 'iloy'); ok(await vis(p, '.dt .dt-list .dt-row') === 8, 'loyers : une ligne par lot');
  await p.click('.dt .dt-list .dt-row >> nth=0'); await p.waitForTimeout(300);
  ok(/Lot|·/.test(await txt(p, '.dt-ttl h2')) && await vis(p, '.dt-back') === 1 && /12 derniers mois/.test(await txt(p, '.dt-body')), 'lot : locataire, statut et historique 12 mois');
  ok(await vis(p, '.dt-actions .btn') >= 2, 'lot : actions (fiche locataire, message)');
  await closeSheet(p);
  // occupation → lot
  await sheet(p, 'iocc'); ok(await vis(p, '.dt .dt-list .dt-row') === 8 && /jours loués/.test(await txt(p, '.dt-note')), 'occupation : par lot + explication'); await closeSheet(p);
  // lot depuis l'accueil
  await p.click('.ih-lots .dt-row >> nth=1'); await p.waitForSelector('.dt'); ok(/12 derniers mois/.test(await txt(p, '.dt-body')), 'un lot de l’accueil ouvre sa fiche'); await closeSheet(p);
  // loyers à récupérer (fiche ouverte directement : aucun retard dans les données de test)
  await p.evaluate(() => import('/js/views/detail.js').then((m) => m.openDetail('iimp'))); await p.waitForSelector('.dt'); await p.waitForTimeout(250);
  ok(/Tous les loyers sont à jour|WhatsApp/.test(await txt(p, '.dt-body')) && /Encaisser les loyers/.test(await txt(p, '.dt-body')), 'loyers à récupérer : état + bouton « Encaisser les loyers »'); await closeSheet(p);
  // ma part / total
  const v1 = await txt(p, '[data-kpi="ipat"] .kt-v');
  await p.click('.top .seg button >> text=Total'); await p.waitForTimeout(400);
  const v2 = await txt(p, '[data-kpi="ipat"] .kt-v');
  ok(v1 !== v2, 'Ma part ↔ Total (100 %) change les montants', `${v1} / ${v2}`);
  await p.click('.top .seg button >> nth=0'); await p.waitForTimeout(300);
  // confidentialité
  await p.click('.top-eye'); await p.waitForTimeout(250); await sheet(p, 'irend');
  ok(!/\d[\d\s  ]*MAD/.test(await txt(p, '.dt-body')), 'mode présentation : aucun montant lisible'); await closeSheet(p); await p.click('.top-eye');
  // gestion complète
  await p.click('[data-kpi="iloyers"]'); await p.waitForSelector('.ig-monthnav'); ok(/Échéances/.test(await txt(p, '.page')) && p.url().endsWith('#/finances'), 'lien « Échéances & encaissements » : Finances');
  await p.goto(srv.url + '/#/report'); await p.waitForSelector('table.rp'); ok(/Revenu locatif/.test(await txt(p, 'table.rp')), 'reporting immobilier toujours disponible');
  ok(p.errs.length === 0, 'aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
{
  console.log('—— iPhone');
  const { ctx, p } = await open(devices['iPhone 14']);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'aucun débordement horizontal');
  const clip = await p.$$eval('.kt-v', (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
  ok(clip === 0, 'aucun montant coupé dans les tuiles', String(clip));
  await p.click('[data-kpi="irend"]'); await p.waitForSelector('.dt'); await p.waitForTimeout(300);
  const box = await p.$eval('.modal.sheet', (e) => { const r = e.getBoundingClientRect(); return { h: Math.round(r.height / innerHeight * 100), w: Math.round(r.width), ww: innerWidth }; });
  ok(box.h >= 88 && box.w === box.ww, 'fiche : feuille plein écran', JSON.stringify(box)); await closeSheet(p);
  ok(p.errs.length === 0, 'iPhone : aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
{
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, { theme: 'dark' });
  await sheet(p, 'ipat'); await closeSheet(p); await sheet(p, 'iroi'); await closeSheet(p);
  ok(p.errs.length === 0, 'sombre : aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
await b.close(); srv.close(); console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
