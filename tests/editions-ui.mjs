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
  db.recurring = [rec({ libelle: 'Netflix', activite: 'Perso', sens: 'Dépense', categorie: 'Abonnements', montant: 14 }), rec({ libelle: 'Syndic immeuble', activite: 'Immobilier', sens: 'Dépense', categorie: 'Syndic', montant: 500, devise: 'MAD' }), rec({ libelle: 'Expert-comptable', activite: 'Entreprise', sens: 'Dépense', categorie: 'Comptabilité', montant: 90 })];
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
  ok(JSON.stringify(nav) === JSON.stringify(['Accueil', 'Reporting', 'Opérations', 'Importer un relevé', 'Patrimoine', 'Bourse', 'Automatismes', 'Paramètres']), 'menu : Accueil, Reporting, Opérations, Importer un relevé, Patrimoine, Bourse, Automatismes, Paramètres', nav.join(', '));
  ok(await p.$('.navmore') === null, 'menu : pas de « Plus » (tout est visible)');
  ok((await p.$eval('html', (e) => e.dataset.ui)) === 'simple', 'affichage simple par défaut');
  ok(await vis(p, '.top .seg') === 0, 'pas de bouton de répartition par activité (Perso uniquement)');
  const dash = await txt(p, '.page');
  ok(await vis(p, '[data-kpi="pat"]') === 1 && await vis(p, '[data-kpi="cash"]') === 1 && await vis(p, '[data-kpi="rev"]') === 1 && await vis(p, '[data-kpi="dep"]') === 1 && await vis(p, '[data-kpi="res"]') === 1 && await vis(p, '[data-kpi="inv"]') === 1 && await vis(p, '[data-kpi="moy"]') === 1, 'accueil : tuiles Patrimoine, Cashflow, Revenus, Dépenses, Résultat, Investi et Moyennes');
  ok(!/Que faire de ton argent/.test(dash) && !/dorment/.test(dash), 'accueil : pas de conseils (ils sont dans Finance Pro)');
  ok(await vis(p, '.hero-act') === 0 && await vis(p, '[data-kpi="import"]') === 1, 'accueil : plus de boutons ronds, une seule ligne « Importer un relevé »');
  // reporting façon Excel
  await p.goto(srv.url + '/#/report'); await p.waitForSelector('table.rp'); await p.waitForTimeout(300);
  const heads = await p.$$eval('table.rp thead th', (els) => els.map((e) => e.innerText.trim()));
  const y = new Date().getFullYear();
  ok(heads.length === 16 && heads[1] === String(y - 1) && heads[2].startsWith('janv.') && heads[14] === String(y) && heads[15] === String(y + 1), 'reporting : colonnes année précédente, 12 mois, année, année suivante', heads.join('|'));
  ok(await p.$('table.rp thead th.rp-cur') !== null, 'reporting : mois en cours surligné');
  const labels = await p.$$eval('table.rp tbody th', (els) => els.map((e) => e.innerText.trim()));
  ok(['Revenu', 'Dépense courante', 'Dépense exceptionnelle', 'Dépense totale', 'Résultat', 'Projets & Investissement', 'Impôts IR', 'CashFlow', 'Patrimoine', '% Épargne'].every((l) => labels.includes(l)), 'reporting : lignes de la feuille (Revenu → % Épargne)', labels.filter((l) => !/^[a-z]/.test(l)).join('|'));
  const bg = await p.$eval('table.rp tr.k-res td.rp-month', (e) => getComputedStyle(e).backgroundColor);
  ok(bg === 'rgb(146, 208, 80)', 'reporting : bande Résultat verte comme la feuille', bg);
  const before = (await p.$$('table.rp tbody tr')).length;
  await p.click('table.rp .rp-tog >> nth=1'); await p.waitForTimeout(200);
  ok((await p.$$('table.rp tbody tr')).length > before, 'reporting : une ligne ▸ se déplie (détail par catégorie)');
  await p.click('.rp-yearnav button >> nth=0'); await p.waitForTimeout(200);
  ok((await txt(p, '.rp-yearnav b')) === String(y - 1), 'reporting : navigation entre années');
  await p.screenshot({ path: '/tmp/ed-perso-report.png', fullPage: true });
  // opérations : uniquement Perso
  await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.txlist');
  const libs = await p.$$eval('.txlist .c-lib .lib', (els) => els.map((e) => e.innerText));
  ok(libs.length > 5 && !libs.some((l) => /Charges refacturées|Caution reçue|Restitution caution|Distribution aux associés/.test(l)), 'opérations : aucune opération immobilière ni d’entreprise', libs.slice(0, 6).join(' | '));
  await p.click('.side .btn.primary'); await p.waitForSelector('.modal input.amount');
  ok(!(await txt(p, '.modal')).includes('Activité'), 'nouvelle opération : pas de choix d’activité (Perso)');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  // écran d'un autre module : renvoie à l'accueil
  await p.goto(srv.url + '/#/reco'); await p.waitForTimeout(400);
  ok(/^(Bonjour|Bonsoir)/.test(await txt(p, '.top h1')), 'lien vers un écran de Finance Pro (#/reco) → accueil');
  // bourse : page dédiée dans Finance
  await p.goto(srv.url + '/#/bourse'); await p.waitForSelector('.page .card'); await p.waitForTimeout(500);
  ok((await txt(p, '.top h1')).startsWith('Bourse') && /Alphabet/.test(await txt(p, '.page')), 'bourse : page dédiée avec les positions');
  // patrimoine : bourse en lecture, pas de lien vers les écrans Pro
  await p.goto(srv.url + '/#/wealth'); await p.waitForSelector('.page .card'); await p.waitForTimeout(600);
  const w = await txt(p, '.page');
  ok(/Ma bourse/.test(w) && /Alphabet/.test(w), 'patrimoine : positions de bourse en lecture');
  ok(await p.$$eval('.page tr.click', (e) => e.length) === 1 && /Ouvrir ma bourse/.test(await txt(p, '.page')), 'patrimoine : la ligne Bourse mène à la page Bourse (immobilier en lecture)');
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
  ok(tabs.join('|') === 'Accueil|Reporting||Opérations|Plus', 'iPhone : barre Accueil, Reporting, +, Opérations, Plus', tabs.join('|'));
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
  ok(JSON.stringify(nav) === JSON.stringify(['Accueil', 'Entreprise', 'Bourse', 'Conseils']), 'menu : Accueil, Entreprise, Bourse, Conseils (plus d’immobilier)', nav.join(', '));
  await p.click('.navmore'); await p.waitForTimeout(150);
  const more = await p.$$eval('.navsub a', (els) => els.map((e) => e.textContent.trim()));
  ok(['Opérations', 'Impôt', 'Objectifs', 'Actualités', 'Patrimoine', 'Automatismes', 'Paramètres'].every((x) => more.includes(x)) && !more.includes('Immobilier'), '« Plus » : opérations, impôt, objectifs, actualités, patrimoine, automatismes, paramètres', more.join(', '));
  ok((await p.$eval('html', (e) => e.dataset.ui)) === 'complet', 'affichage complet par défaut');
  const tiles = await p.$$eval('.protile .t', (els) => els.map((e) => e.innerText.trim()));
  ok(tiles.join('|') === 'Entreprise|Bourse|Immobilier', 'accueil : tuiles Entreprise, Bourse et lien Immobilier', tiles.join('|'));
  ok((await p.$eval('.protile >> nth=2', (e) => e.href)).includes('finance-immo-mh'), 'tuile Immobilier → application Finance Immo');
  ok((await txt(p, '.hero')).includes('Patrimoine global'), 'accueil : patrimoine global en lecture');
  ok(!/loyer/i.test(await txt(p, '.card.todo')), 'À faire : pas d’alerte de loyers (dans Finance Immo)');
  await p.screenshot({ path: '/tmp/ed-pro-home.png' });
  await p.goto(srv.url + '/#/immo'); await p.waitForTimeout(400);
  ok((await txt(p, '.top h1')).startsWith('Accueil'), '#/immo indisponible dans Finance Pro → accueil');
  await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.page .card');
  const libs = await p.$$eval('.txlist .txav', (els) => [...new Set(els.map((e) => e.className.replace('txav', '').trim()))]);
  ok(libs.every((a) => a === 'Entreprise'), 'opérations : entreprise uniquement', libs.join(','));
  ok(await vis(p, '.top .seg') === 0, 'pas de bouton de répartition (une seule activité)');
  await p.click('.side .btn.primary'); await p.waitForSelector('.modal input.amount');
  ok(!(await txt(p, '.modal')).includes('Activité'), 'nouvelle opération : entreprise (pas de choix d’activité)');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  await p.goto(srv.url + '/#/wealth'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  ok(await p.$('button:has-text("Nouveau relevé")') === null && /lecture seule/.test(await txt(p, '.page')), 'patrimoine : lecture seule (relevés dans Finance)');
  for (const r of ['reco', 'bourse', 'impot', 'goals', 'news', 'entreprise']) { await p.goto(srv.url + '/#/' + r); await p.waitForSelector('.page .card', { timeout: 10000 }).catch(() => {}); ok(!(await txt(p, '.top h1')).startsWith('Accueil') && await p.$('.page pre') === null, `écran ${r} disponible`); }
  await p.goto(srv.url + '/#/recurring'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  const r = await txt(p, '.page');
  ok(/Expert-comptable/.test(r) && !/Syndic immeuble/.test(r) && !/Netflix/.test(r), 'automatismes : récurrents de l’entreprise seulement');
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.toggles');
  const t = await txt(p, '.toggles');
  ok(/Factures/.test(t) && !/Loyers en retard/.test(t) && !/Rappel de saisie/.test(t), 'notifications : entreprise, échéances, briefing (pas les loyers)');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}
{
  const { ctx, p, srv } = await open('pro', 8824, devices['iPhone 14']);
  const tabs = await p.$$eval('.tabbar > *', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
  ok(tabs.join('|') === 'Accueil|Entreprise||Bourse|Plus', 'iPhone : barre Accueil, Entreprise, +, Bourse, Plus', tabs.join('|'));
  await p.screenshot({ path: '/tmp/ed-pro-m.png' });
  ok(!p.errs.length, 'iPhone : aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}

// ======================= Finance Immo =======================
{
  console.log('—— Finance Immo');
  const { ctx, p, srv, api, dir } = await open('immo', 8826);
  const mf = JSON.parse(fs.readFileSync(dir + '/manifest.webmanifest', 'utf8'));
  ok(mf.short_name === 'Finance Immo' && mf.icons.every((i) => i.src.startsWith('/icons/immo-')) && fs.existsSync(dir + mf.icons[0].src), 'manifeste : nom « Finance Immo », icônes immeuble');
  ok((await txt(p, '.side .brand')).trim() === 'Finance Immo', 'menu : marque « Finance Immo »');
  const nav = await navLabels(p);
  ok(JSON.stringify(nav) === JSON.stringify(['Accueil', 'Loyers', 'Reporting', 'Opérations', 'Automatismes', 'Paramètres']), 'menu : Accueil, Loyers, Reporting, Opérations, Automatismes, Paramètres', nav.join(', '));
  ok(await vis(p, '[data-kpi="ipat"]') === 1 && await vis(p, '[data-kpi="icash"]') === 1 && await vis(p, '[data-kpi="irend"]') === 1 && await vis(p, '[data-kpi="iroi"]') === 1 && await vis(p, '[data-kpi="iocc"]') === 1 && (await p.url()).endsWith('/'), 'accueil = tuiles d’investisseur (valeur nette, cash-flow, rendement, ROI, occupation)');
  await p.goto(srv.url + '/#/loyers'); await p.waitForSelector('.page .card'); await p.waitForTimeout(400);
  ok(/Suivi des loyers/.test(await txt(p, '.page')), 'Loyers & locataires : l’écran de gestion complet (grille des loyers)');
  await p.goto(srv.url + '/#/immo'); await p.waitForSelector('.kt');
  await p.goto(srv.url + '/#/report'); await p.waitForSelector('table.rp'); await p.waitForTimeout(300);
  const labels = await p.$$eval('table.rp tbody th', (els) => els.map((e) => e.innerText.trim()));
  ok(['Revenu locatif', 'Dépense d’exploitation', 'Résultat d’exploitation', 'Investissement', 'Financement net', 'Trésorerie du projet', 'Taux d’occupation', '% Marge'].every((l) => labels.includes(l)) && labels.includes('Loyer'), 'reporting immobilier : revenus, exploitation, résultat, investissement, financement, trésorerie, occupation', labels.join('|'));
  ok(/en dirhams, ma part/.test(await txt(p, '.rp-bar')), 'reporting en dirhams, ma part');
  const resMine = await p.$eval('table.rp tr.k-res td:nth-last-child(2)', (e) => e.innerText);
  await p.click('.top .seg button:has-text("Total")'); await p.waitForTimeout(300);
  const resAll = await p.$eval('table.rp tr.k-res td:nth-last-child(2)', (e) => e.innerText);
  ok(resMine !== resAll && /100 %/.test(await txt(p, '.rp-bar')), 'bascule ma part / 100 %', `${resMine} → ${resAll}`);
  await p.screenshot({ path: '/tmp/ed-immo-report.png', fullPage: true });
  await p.goto(srv.url + '/#/ops'); await p.waitForSelector('.txlist');
  const acts = await p.$$eval('.txlist .txav', (els) => [...new Set(els.map((e) => e.className.replace('txav', '').trim()))]);
  ok(acts.join() === 'Immobilier', 'opérations : immobilier uniquement', acts.join(','));
  await p.click('.side .btn.primary'); await p.waitForSelector('.modal input.amount');
  const modal = await txt(p, '.modal');
  ok(!modal.includes('Activité') && /MAD/.test(modal), 'nouvelle opération : immobilier, en dirhams');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  for (const r of ['dashboard', 'bourse', 'reco', 'entreprise', 'wealth']) { await p.goto(srv.url + '/#/' + r); await p.waitForTimeout(250); ok(await vis(p, '[data-kpi="ipat"]') === 1, `#/${r} indisponible → accueil immobilier`); }
  await p.goto(srv.url + '/#/recurring'); await p.waitForSelector('.page .card'); await p.waitForTimeout(300);
  const rr = await txt(p, '.page');
  ok(/Syndic immeuble/.test(rr) && !/Netflix/.test(rr) && !/Expert-comptable/.test(rr), 'automatismes : récurrents immobiliers seulement');
  const gen = await p.$('button:has-text("Générer")');
  if (gen) { await gen.click(); await p.waitForTimeout(500); }
  const call = api.log.find((x) => x.rpc === 'apply_ops' && JSON.stringify(x.body).includes('generate_recurring'));
  ok(call && JSON.stringify(call.body).includes('"activites":["Immobilier"]'), 'génération des récurrents : immobilier uniquement');
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.toggles');
  const t = await txt(p, '.toggles');
  ok(/Loyers en retard/.test(t) && /électricité/.test(t) && !/Factures/.test(t) && !/Rappel de saisie/.test(t), 'notifications : loyers, électricité, échéances');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}
{
  const { ctx, p, srv } = await open('immo', 8827, devices['iPhone 14']);
  const tabs = await p.$$eval('.tabbar > *', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
  ok(tabs.join('|') === 'Accueil|Loyers||Opérations|Plus', 'iPhone : barre Accueil, Loyers, +, Opérations, Plus', tabs.join('|'));
  await p.screenshot({ path: '/tmp/ed-immo-m.png' });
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
  await p.goto(srv.url + '/#/report'); await p.waitForSelector('table.rp');
  await p.click('.rp-bar .seg button:has-text("Immobilier")'); await p.waitForTimeout(300);
  ok((await txt(p, 'table.rp')).includes('Revenu locatif'), 'Cockpit : reporting Perso et Immobilier au choix');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close(); srv.close();
}
await b.close();
console.log(`\n${n - fails}/${n} contrôles réussis`); process.exit(fails ? 1 : 0);
