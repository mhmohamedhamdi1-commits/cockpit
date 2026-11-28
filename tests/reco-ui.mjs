// Scénario d'interface de l'écran « Recommandations » (fausse API) : plan, bourse, immobilier, startups, assistant IA,
// carte du tableau de bord, relevé de soldes et « Mes comptes » (Disponible Oui/Non). Captures dans /tmp/reco-*.png.
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb, demoActus } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

buildDist('/tmp/dist-reco'); const srv = await serveDist(8811, '/tmp/dist-reco');
const b = await launch();
let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
async function open(dev, prefs = {}) {
  const ctx = await b.newContext(dev); const db = buildMockDb();
  if (typeof demoActus === 'function' && !db.actus) db.actus = demoActus();
  await installMockApi(ctx, db); await initSession(ctx, makeSession(), prefs);
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection/.test(m.text())) p.errs.push(m.text()); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.page .card');
  return { ctx, p, db };
}
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');

for (const [tag, dev] of [['d', { viewport: { width: 1280, height: 900 } }], ['m', devices['iPhone 14']]]) {
  console.log(`—— ${tag === 'd' ? 'Ordinateur' : 'iPhone'}`);
  const { ctx, p, db } = await open(dev);
  ok(await p.$('.reco-teaser') !== null, 'accueil : carte « Que faire de ton argent ? »');
  if (tag === 'd') ok(await p.$('.nav a[href="#/reco"]') !== null, 'menu : entrée Recommandations');
  await p.goto(srv.url + '/#/reco'); await p.waitForSelector('.reco-actions'); await p.waitForTimeout(300);
  const plan = await txt(p, '.page');
  ok(/Épargne de précaution/.test(plan) && /Argent qui dort/.test(plan), 'plan : indicateurs (précaution, argent qui dort)');
  ok((await p.$$('.reco-actions li')).length >= 2, 'plan : actions priorisées');
  ok((await p.$$('.reco-poche')).length >= 3, 'plan : poches d’investissement');
  ok(await p.$('.chart svg') !== null, 'plan : projection sur 10 ans');
  await p.screenshot({ path: `/tmp/reco-plan-${tag}.png`, fullPage: tag === 'd' });
  await p.click('.reco-settings .seg button:has-text("Dynamique")'); await p.waitForTimeout(500);
  ok(db.params.some((x) => x.cle === 'reco_profil' && x.valeur === 'dynamique'), 'plan : profil Dynamique enregistré');
  ok((await txt(p, '.page')).includes('Startups & financement participatif'), 'plan : profil dynamique → poche startups');
  await p.selectOption('.reco-inline select', '12'); await p.waitForTimeout(500);
  ok(db.params.some((x) => x.cle === 'reco_mois_precaution' && x.valeur === '12'), 'plan : 12 mois de précaution enregistrés');
  // bourse
  await p.click('.reco-tabs button:has-text("Bourse")'); await p.waitForSelector('.reco-stock'); await p.waitForTimeout(700);
  const bt = await txt(p, '.page');
  ok(/Mon portefeuille/.test(bt) && /Socle : conserver/.test(bt), 'bourse : ETF reconnu comme socle');
  ok(/Airbus SE/.test(bt) && /Alphabet/.test(bt), 'bourse : avis sur les lignes détenues');
  const ideasPart = (bt.split('Actions à acheter selon les analystes')[1] || '').split('Chutes temporaires')[0];
  ok(/ASML Holding/.test(ideasPart), 'bourse : idée d’achat (ASML)');
  ok(!/Teleperformance/.test(ideasPart) && !/Airbus/.test(ideasPart), 'bourse : ni titre « à éviter » ni titre détenu dans les idées');
  ok(/Nike/.test(bt.split('Chutes temporaires')[1] || ''), 'bourse : repli temporaire (Nike)');
  ok(/Anthropic, PBC/.test(bt) && /NewCo Robotics/.test(bt), 'bourse : IPO récentes et à venir');
  await p.click('.reco-stock summary >> nth=1'); await p.waitForTimeout(200);
  ok(/Consensus de \d+ analystes/.test(await txt(p, '.reco-stock[open]')), 'bourse : détail du consensus au clic');
  await p.screenshot({ path: `/tmp/reco-bourse-${tag}.png`, fullPage: tag === 'd' });
  // immobilier
  await p.click('.reco-tabs button:has-text("Immobilier")'); await p.waitForSelector('.reco-annres'); await p.waitForTimeout(300);
  ok((await txt(p, '.reco-capout')).includes('Budget total'), 'immo : capacité d’achat');
  ok((await p.$$('.reco-ztable tbody tr')).length >= 40, 'immo : tableau des marchés');
  await p.click('.reco-filters .seg button:has-text("Maroc")'); await p.waitForTimeout(300);
  const zt = await txt(p, '.reco-ztable');
  ok(/Casablanca/.test(zt) && !/Saint-Étienne/.test(zt), 'immo : filtre Maroc');
  ok((await p.$$('.reco-topz')).length >= 1 && (await p.$$('.reco-topz .links a')).length >= 4, 'immo : meilleurs marchés + liens d’annonces');
  const v0 = await txt(p, '.verdict');
  await p.fill('.reco-ann input[aria-label="Prix affiché"]', '900000'); await p.press('.reco-ann input[aria-label="Prix affiché"]', 'Tab'); await p.waitForTimeout(300);
  ok((await txt(p, '.verdict')) !== v0, 'immo : l’analyse se met à jour quand le prix change', v0);
  await p.click('.reco-annres button:has-text("Suivre cette annonce")'); await p.waitForTimeout(500);
  ok(db.params.some((x) => x.cle === 'reco_annonces' && JSON.parse(x.valeur).length === 1), 'immo : annonce suivie enregistrée');
  ok((await p.$$('.reco-sv')).length === 1, 'immo : liste des annonces suivies');
  await p.screenshot({ path: `/tmp/reco-immo-${tag}.png`, fullPage: tag === 'd' });
  // startups
  await p.click('.reco-tabs button:has-text("Startups")'); await p.waitForSelector('.reco-plat');
  ok((await p.$$('.reco-plat')).length >= 6, 'startups : plateformes de référence');
  ok(/Enveloppe maximale conseillée/.test(await txt(p, '.page')), 'startups : enveloppe maximale');
  await p.screenshot({ path: `/tmp/reco-startups-${tag}.png`, fullPage: tag === 'd' });
  // assistant IA
  await p.click('.reco-tabs button:has-text("Assistant IA")'); await p.waitForSelector('input[aria-label="Clé d’API"]');
  await p.fill('input[aria-label="Clé d’API"]', 'mauvaise-cle'); await p.click('button:has-text("Tester et activer")'); await p.waitForTimeout(500);
  ok(/ne ressemble pas/.test(await txt(p, '.page .err')), 'IA : clé invalide refusée avec un message clair');
  await p.fill('input[aria-label="Clé d’API"]', 'AIzaSyDUMMY-DUMMY-DUMMY-DUMMY12'); await p.click('button:has-text("Tester et activer")'); await p.waitForSelector('.reco-quick', { timeout: 5000 }).catch(() => {});
  ok(await p.$('.reco-quick') !== null, 'IA : assistant activé');
  await p.click('.reco-quick button >> nth=0'); await p.waitForSelector('.reco-answer', { timeout: 5000 }).catch(() => {});
  ok(await p.$('.reco-answer .reco-md h3') !== null && (await p.$$('.reco-answer li')).length === 2, 'IA : réponse affichée (titres, listes)');
  ok((await p.$('.reco-answer b')) !== null, 'IA : gras rendu sans HTML injecté');
  await p.screenshot({ path: `/tmp/reco-ia-${tag}.png`, fullPage: tag === 'd' });
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}

{
  const { ctx, p } = await open(devices['iPhone 14'], { theme: 'dark' });
  await p.goto(srv.url + '/#/reco?tab=immo'); await p.waitForSelector('.reco-annres'); await p.waitForTimeout(300);
  ok((await p.$eval('.reco-tabs .seg button.on', (e) => e.innerText)).includes('Immo'), 'lien direct #/reco?tab=immo');
  await p.screenshot({ path: '/tmp/reco-immo-dark.png' });
  ok(!p.errs.length, 'sombre : aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}

{
  console.log('—— Relevé et comptes (iPhone)');
  const { ctx, p, db } = await open(devices['iPhone 14']);
  await p.goto(srv.url + '/#/wealth'); await p.waitForSelector('.page .card');
  await p.click('button:has-text("Nouveau relevé")'); await p.waitForSelector('.relrow');
  const names = await p.$$eval('.relrow .rel-name b', (els) => els.map((e) => ({ t: e.innerText, w: e.getBoundingClientRect().width, sw: e.scrollWidth })));
  ok(names.length === 3 && names.every((x) => x.t && x.w >= 90 && x.sw <= x.w + 1), 'relevé : noms des comptes entièrement visibles', JSON.stringify(names));
  await p.fill('.relrow >> nth=0 >> input', '3100'); await p.click('button:has-text("Enregistrer le relevé")'); await p.waitForTimeout(600);
  ok(db.snapshots.some((s) => s.compte === 'Compte principal' && Number(s.solde) === 3100), 'relevé : solde enregistré');
  await p.click('button:has-text("Gérer les comptes")'); await p.waitForSelector('.accrow');
  const inputs = await p.$$eval('.acc-name input', (els) => els.map((e) => e.getBoundingClientRect().width));
  ok(inputs.every((w) => w > 250), 'comptes : champ du nom large sur iPhone', JSON.stringify(inputs));
  const seg = await p.$eval('.acc-dispo', (e) => e.getBoundingClientRect().width);
  ok(seg < 140, 'comptes : Disponible = petit Oui / Non', String(seg));
  await p.click('.accrow >> nth=1 >> .acc-dispo button:has-text("Non")'); await p.click('.modal button:has-text("Enregistrer")'); await p.waitForTimeout(600);
  ok(db.accounts.some((a) => a.nom === 'Livret A' && a.dispo === 'Non'), 'comptes : Livret A passé en « Non » (bloqué)');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | ')); await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
