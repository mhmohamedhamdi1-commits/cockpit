// Trois applications, un seul code : Finance (perso), Finance Pro (projets) et Cockpit (complète). Fausse API.
// Vérifie pour chaque édition : nom, icônes, menu, écrans disponibles, activités, accueil, patrimoine, récurrents, notifications.
import fs from 'node:fs';
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb, UID } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

const b = await launch();
let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const vis = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => e.offsetParent !== null).length);
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const rec = (o) => ({ id: crypto.randomUUID(), user_id: UID, seq: Math.floor(Math.random() * 1e6), version: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), deleted_at: null, jour: 5, devise: 'EUR', nature: 'Courant', actif: 'Oui', debut: null, fin: null, tiers: '', lot: '', projet_id: null, ...o });

async function open(edition, port, dev = { viewport: { width: 1280, height: 900 } }, prefs = {}, { rawPrefs } = {}) {
  const dir = `/tmp/dist-ed-${edition}`; buildDist(dir, edition);
  const srv = await serveDist(port, dir);
  const ctx = await b.newContext(dev); const db = buildMockDb();
  db.recurring = [rec({ libelle: 'Netflix', activite: 'Perso', sens: 'Dépense', categorie: 'Abonnements', montant: 14 }), rec({ libelle: 'Syndic immeuble', activite: 'Immobilier', sens: 'Dépense', categorie: 'Syndic', montant: 500, devise: 'MAD' })];
  const api = await installMockApi(ctx, db);
  if (rawPrefs) await ctx.addInitScript((p) => { localStorage.setItem('cockpit.prefs.v1', JSON.stringify(p)); }, rawPrefs);
  await initSession(ctx, makeSession(), { uiMode: undefined, ...prefs });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket connection/.test(m.text())) p.errs.push(m.text()); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.page .card');
  return { ctx, p, db, srv, api, dir };
}
const navLabels = (p) => p.$$eval('.nav > a', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));

// ======================= Finance (perso) =======================
{
  console.log('—— Finance (perso)');
  const { ctx, p, db, srv, api, dir } = await open('perso', 8821);
  const mf = JSON.parse(fs.readFileSync(dir + '/manifest.webmanifest', 'utf8'));
  ok(mf.short_name === 'Finance' && mf.id === '/?app=perso' && mf.icons.every((i) => i.src.startsWith('/icons/perso-')) && fs.existsSync(dir + mf.icons[0].src), 'manifeste : nom « Finance », icônes porte-monnaie, identifiant propre');
  ok(/<title>Finance<\/title>/.test(fs.readFileSync(dir + '/index.html', 'utf8')) && fs.readFileSync(dir + '/config.js', 'utf8').includes('"edition": "perso"'), 'titre et configuration de l’édition');
  ok((await txt(p, '.side .brand')).trim() === 'Finance', 'menu : marque « Finance »');
  const nav = await navLabels(p);
  ok(JSON.stringify(nav) === JSON.stringify(['Accueil', 'Opérations', 'Patrimoine', 'Automatismes', 'Paramètres']), 'menu : Accueil, Opérations, Patrimoine, Automatismes, Paramètres', nav.join(', '));
  ok(await p.$('.navmore') === null, 'menu : pas de « Plus » (tout est visible)');
  ok((await p.$eval('html', (e) => e.dataset.ui)) === 'simple', 'affichage simple par défaut');
  ok(await vis(p, '.top .seg') === 0, 'pas de bouton de répartition par activité (Perso uniquement)');
  const dash = await txt(p, '.page');
  ok(/Cashflow disponible théorique/.test(dash) && /Revenus par source/.test(dash), 'accueil : brique cashflow perso et revenus par source visibles');
  ok(!/Que faire de ton argent/.test(dash) && !/dorment/.test(dash), 'accueil : pas de conseils (ils sont dans Finance Pro)');
  ok(await vis(p, '.hero-act') === 3 && /Relevé/.test(await txt(p, '.hero-actions')), 'accueil : Nouvelle opération, Importer, Relevé');
  // opérations : uniquement Perso
  await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.txlist');
  const libs = await p.$$eval('.txlist .c-lib .lib', (els) => els.map((e) => e.innerText));
  ok(libs.length > 5 && !libs.some((l) => /Charges refacturées|Caution reçue|Restitution caution|Distribution aux associés/.test(l)), 'opérations : aucune opération immobilière ni d’entreprise', libs.slice(0, 6).join(' | '));
  await p.click('.side .btn.primary'); await p.waitForSelector('.modal input.amount');
  ok(!(await txt(p, '.modal')).includes('Activité'), 'nouvelle opération : pas de choix d’activité (Perso)');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // écran d'un autre module : renvoie à l'accueil
  await p.goto(srv.url + '/#/bourse'); await p.waitForTimeout(400);
  ok((await txt(p, '.top h1')).startsWith('Accueil'), 'lien vers un écran de Finance Pro (#/bourse) → accueil');
  // patrimoine : bourse en lecture, pas de lien vers les écrans Pro
  await p.goto(srv.url + '/#/wealth'); await p.waitForSelector('.page .card'); await p.waitForTimeout(600);
  const w = await txt(p, '.page');
  ok(/Ma bourse/.test(w) && /Alphabet/.test(w), 'patrimoine : positions de bourse en lecture');
  ok(await p.$('.page tr.click') === null, 'patrimoine : lignes bourse / immobilier non cliquables (gérées dans Finance Pro)');
  ok(await p.$('button:has-text("Nouveau relevé")') !== null, 'patrimoine : relevés de soldes saisis ici');
  // récurrents : Perso seulement, génération limitée à Perso
  await p.goto(srv.url + '/#/recurring'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  const r = await txt(p, '.page');
  ok(/Netflix/.test(r) && !/Syndic immeuble/.test(r), 'automatismes : récurrents Perso seulement');
  const gen = await p.$('button:has-text("Générer")');
  if (gen) { await gen.click(); await p.waitForTimeout(500); }
  const call = api.log.find((x) => x.rpc === 'apply_ops' && JSON.stringify(x.body).includes('generate_recurring'));
  ok(call && JSON.stringify(call.body).includes('"activites":["Perso"]'), 'génération des récurrents : activité Perso uniquement', String(JSON.stringify(call && call.body)).slice(0, 200));
  // notifications : réglages perso
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.toggles');
  const t = await txt(p, '.toggles');
  ok(/Rappel de saisie/.test(t) && /Relevé de soldes/.test(t) && !/Loyers en retard/.test(t) && !/Factures/.test(t), 'notifications : seulement celles de Finance');
  await p.screenshot({ path: '/tmp/ed-perso-settings.png' });
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}
{
  const { ctx, p, srv } = await open('perso', 8822, devices['iPhone 14']);
  const tabs = await p.$$eval('.tabbar > *', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
  ok(tabs.join('|') === 'Accueil|Opérations||Patrimoine|Plus', 'iPhone : barre Accueil, Opérations, +, Patrimoine, Plus', tabs.join('|'));
  await p.screenshot({ path: '/tmp/ed-perso-m.png' });
  ok(!p.errs.length, 'iPhone : aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}

// ======================= Finance Pro =======================
{
  console.log('—— Finance Pro');
  const { ctx, p, srv, api, dir } = await open('pro', 8823);
  const mf = JSON.parse(fs.readFileSync(dir + '/manifest.webmanifest', 'utf8'));
  ok(mf.short_name === 'Finance Pro' && mf.icons.every((i) => i.src.startsWith('/icons/pro-')), 'manifeste : nom « Finance Pro », icônes mallette');
  ok((await txt(p, '.side .brand')).trim() === 'Finance Pro', 'menu : marque « Finance Pro »');
  const nav = await navLabels(p);
  ok(JSON.stringify(nav) === JSON.stringify(['Accueil', 'Immobilier', 'Entreprise', 'Bourse', 'Conseils']), 'menu : Accueil, Immobilier, Entreprise, Bourse, Conseils', nav.join(', '));
  await p.click('.navmore'); await p.waitForTimeout(150);
  const more = await p.$$eval('.navsub a', (els) => els.map((e) => e.textContent.trim()));
  ok(['Opérations', 'Impôt', 'Objectifs', 'Actualités', 'Patrimoine', 'Automatismes', 'Paramètres'].every((x) => more.includes(x)) && !more.includes('À valider'), '« Plus » : opérations, impôt, objectifs, actualités, patrimoine, automatismes, paramètres', more.join(', '));
  ok((await p.$eval('html', (e) => e.dataset.ui)) === 'complet', 'affichage complet par défaut');
  ok(await vis(p, '.protile') === 3, 'accueil : tuiles Immobilier, Entreprise, Bourse');
  ok((await txt(p, '.hero')).includes('Patrimoine global'), 'accueil : patrimoine global en lecture');
  ok((await txt(p, '.card.todo')).includes('dorment') || (await txt(p, '.card.todo')).length > 10, 'accueil : « À faire » avec le conseil du moment');
  await p.screenshot({ path: '/tmp/ed-pro-home.png' });
  await p.click('.protile >> nth=0'); await p.waitForTimeout(300);
  ok((await p.url()).includes('#/immo'), 'tuile Immobilier → écran Immobilier');
  // opérations : immobilier + entreprise, répartition par activité
  await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.txlist');
  const libs = await p.$$eval('.txlist .c-lib .lib', (els) => els.map((e) => e.innerText));
  ok(libs.some((l) => /Loyer|Charges refacturées/.test(l)) && !libs.some((l) => /Salaire LVMH|Monoprix|Sushi/.test(l)), 'opérations : projets uniquement (pas de dépenses perso)', libs.slice(0, 5).join(' | '));
  const seg = await p.$$eval('.top .seg button', (els) => els.map((e) => e.innerText.trim()));
  ok(seg.join('|') === 'Tout|Entreprise|Immobilier', 'bouton de répartition : Tout / Entreprise / Immobilier', seg.join('|'));
  await p.click('.side .btn.primary'); await p.waitForSelector('.modal input.amount');
  const acts = (await p.$$eval('.modal .seg.block button', (els) => els.map((e) => e.innerText.trim()))).filter((x) => !/Dépense|Revenu/.test(x));
  ok(acts.join('|') === 'Entreprise|Immobilier', 'nouvelle opération : Entreprise ou Immobilier', acts.join('|'));
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // patrimoine en lecture seule
  await p.goto(srv.url + '/#/wealth'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  ok(await p.$('button:has-text("Nouveau relevé")') === null && /lecture seule/.test(await txt(p, '.page')), 'patrimoine : lecture seule (relevés dans Finance)');
  // conseils, bourse, impôt présents
  for (const r of ['reco', 'bourse', 'impot', 'goals', 'news', 'entreprise']) { await p.goto(srv.url + '/#/' + r); await p.waitForSelector('.page .card', { timeout: 10000 }).catch(() => {}); ok(!(await txt(p, '.top h1')).startsWith('Accueil') && await p.$('.page pre') === null, `écran ${r} disponible`); }
  // récurrents projets
  await p.goto(srv.url + '/#/recurring'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  const r = await txt(p, '.page');
  ok(/Syndic immeuble/.test(r) && !/Netflix/.test(r), 'automatismes : récurrents des projets seulement');
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.toggles');
  const t = await txt(p, '.toggles');
  ok(/Loyers en retard/.test(t) && /Factures/.test(t) && !/Rappel de saisie/.test(t), 'notifications : seulement celles de Finance Pro');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}
{
  const { ctx, p, srv } = await open('pro', 8824, devices['iPhone 14']);
  const tabs = await p.$$eval('.tabbar > *', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
  ok(tabs.join('|') === 'Accueil|Immobilier||Bourse|Plus', 'iPhone : barre Accueil, Immobilier, +, Bourse, Plus', tabs.join('|'));
  await p.screenshot({ path: '/tmp/ed-pro-m.png' });
  ok(!p.errs.length, 'iPhone : aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}

// ======================= Cockpit (complète) =======================
{
  console.log('—— Cockpit (complète)');
  // un ancien choix « simple » posé automatiquement hier est oublié : Cockpit revient en affichage complet
  const { ctx, p, srv } = await open('full', 8825, undefined, {}, { rawPrefs: { uiMode: 'simple' } });
  ok((await p.$eval('html', (e) => e.dataset.ui)) === 'complet', 'Cockpit : affichage complet par défaut (ancien choix automatique oublié)');
  const seg = await p.$$eval('.top .seg button', (els) => els.map((e) => e.innerText.trim()));
  ok(seg.join('|') === 'Tout|Perso|Entreprise|Immobilier|Bourse', 'Cockpit : bouton de répartition Tout / Perso / Entreprise / Immobilier / Bourse', seg.join('|'));
  ok(/Cashflow disponible théorique/.test(await txt(p, '.page')), 'Cockpit : brique cashflow visible');
  ok((await txt(p, '.side .brand')).trim() === 'Cockpit', 'Cockpit : marque inchangée');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}
await b.close();
console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
