// Finance Immo — gestion locative (barre latérale, baux, échéances, paiements, documents PDF, relances, outils). Fausse API.
// node tests/immo-gestion-ui.mjs
import fs from 'node:fs';
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

const b = await launch(); let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
buildDist('/tmp/dist-immo-gestion', 'immo'); const srv = await serveDist(8853, '/tmp/dist-immo-gestion');
async function open(dev, route = '') {
  const ctx = await b.newContext({ ...dev, acceptDownloads: true }); const db = buildMockDb();
  await installMockApi(ctx, db); await initSession(ctx, makeSession(), { uiV: 2 });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime|favicon/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/#/' + route); await p.waitForSelector('.page .card', { timeout: 20000 }); await p.waitForTimeout(600);
  return { ctx, p, db };
}
const go = async (p, r) => { await p.goto(srv.url + '/#/' + r); await p.waitForTimeout(700); };
const clickModalBtn = async (p, label) => { const bs = await p.$$(`.modal button:has-text("${label}"), dialog button:has-text("${label}"), [role=dialog] button:has-text("${label}")`); if (bs.length) { await bs.at(-1).click(); return true; } return false; };

{
  console.log('—— Ordinateur');
  const { ctx, p, db } = await open({ viewport: { width: 1360, height: 900 } });
  const nav = await p.$$eval('.side nav > a', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
  ok(JSON.stringify(nav) === JSON.stringify(['Bureau', 'Biens', 'Locations', 'Locataires', 'Finances', 'Documents', 'Outils', 'Paramètres']), 'barre latérale : Bureau, Biens, Locations, Locataires, Finances, Documents, Outils, Paramètres', nav.join(', '));
  const bureau = await txt(p, '.page');
  ok(/Bien/.test(bureau) && /Location/.test(bureau) && /Encaisser/.test(bureau) && /Quittances/.test(bureau) && /Revenu/.test(bureau) && /Dépense/.test(bureau), 'Bureau : raccourcis (Bien, Location, Encaisser, Quittances, Revenu, Dépense)');
  ok(/Attendu en/.test(bureau) && /Encaissé ce mois/.test(bureau) && /Impayés/.test(bureau) && /Occupation/.test(bureau), 'Bureau : situation du mois');
  ok(/À faire/.test(bureau) && /Rentabilité de vos biens/.test(bureau) && await p.$('[data-kpi="irend"]') !== null, 'Bureau : alertes + rentabilité (tuiles investisseur conservées)');
  // Biens
  await go(p, 'biens');
  const biens = await txt(p, '.page');
  ok(/Résidence Test/.test(biens) && /Propriétaires/.test(biens) && /ma part 67 %/.test(biens) && /Location en cours/.test(biens), 'Biens : immeuble → lots, propriétaires et quotes-parts');
  // Locations : création d'un bail complet
  await go(p, 'locations');
  ok(/Nouvelle location/.test(await txt(p, '.page')) && /En cours/.test(await txt(p, '.page')), 'Locations : liste des baux et création');
  await p.click('button:has-text("Nouvelle location")'); await p.waitForSelector('.modal, [role=dialog]');
  const sel = await p.$('.modal select, [role=dialog] select'); const opts = await sel.$$eval('option', (o) => o.map((x) => x.value).filter(Boolean)); await sel.selectOption(opts[0]);
  const inputs = await p.$$('.modal input[type=text], [role=dialog] input[type=text]');
  await inputs[0].fill('Nadia Test');
  await p.fill('.modal input[type=email], [role=dialog] input[type=email]', 'nadia@test.ma');
  const nums = await p.$$('.modal input[type=number], [role=dialog] input[type=number]'); await nums[0].fill('3000'); await nums[1].fill('200');
  await p.click('.modal button:has-text("Ajouter un montant"), [role=dialog] button:has-text("Ajouter un montant")');
  const lineIn = await p.$$('.ig-line input'); await lineIn[0].fill('Ménage'); await lineIn[1].fill('25');
  await clickModalBtn(p, 'Enregistrer'); await p.waitForTimeout(800);
  const nadia = db.tenants.find((t) => t.nom === 'Nadia Test');
  ok(nadia && nadia.email === 'nadia@test.ma' && Number(nadia.loyer) === 3000 && Array.isArray(nadia.lignes) && nadia.lignes[0].libelle === 'Ménage', 'bail créé : locataire, e-mail, loyer, charges, montant supplémentaire', JSON.stringify(nadia && { e: nadia.email, l: nadia.loyer, li: nadia.lignes }));
  // Finances : échéances → paiement → quittance PDF
  await go(p, 'finances');
  const fin = await txt(p, '.page');
  ok(/Échéances/.test(fin) && /Revenus et dépenses/.test(fin) && /Relances/.test(fin) && /Dépôts de garantie/.test(fin) && /Bilan/.test(fin), 'Finances : onglets Échéances, Revenus et dépenses, Relances, Dépôts de garantie, Bilan');
  ok(/Dû .* encaissé .* reste/.test(fin) && /Quittances du mois/.test(fin), 'échéances du mois avec totaux et actions', fin.slice(0, 600));
  // remonte jusqu'à un mois avec une échéance à encaisser
  for (let i = 0; i < 12 && !(await p.$('table.ig-tbl tr:has(button:has-text("Encaisser"))')); i++) { await p.click('.ig-monthnav > button:first-child').catch(() => {}); await p.waitForTimeout(300); }
  ok(await p.$('table.ig-tbl tr:has(button:has-text("Encaisser"))') !== null, 'une échéance à encaisser est proposée');
  const row = await p.$('table.ig-tbl tr:has(button:has-text("Encaisser"))');
  const before = db.tx.length;
  await (await row.$('button:has-text("Encaisser")')).click(); await p.waitForSelector('.modal input.amount, [role=dialog] input.amount');
  await clickModalBtn(p, 'Enregistrer'); await p.waitForTimeout(900);
  ok(db.tx.length > before && db.tx.slice(before).every((t) => t.activite === 'Immobilier' && /^EC[HC]/.test(t.ref || '')), 'paiement enregistré (opérations Immobilier rattachées à l’échéance)', `${before} → ${db.tx.length}`);
  const dl = p.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await clickModalBtn(p, 'Envoyer la quittance');
  const d = await dl; await p.waitForTimeout(500);
  ok(db.documents.some((x) => x.kind === 'quittance' && /^QU-/.test(x.numero)), 'quittance créée et numérotée', JSON.stringify(db.documents.map((x) => x.kind + ':' + x.numero)));
  let pdfOk = false; if (d) { const path = await d.path(); pdfOk = fs.readFileSync(path).subarray(0, 8).toString() === '%PDF-1.4' && fs.statSync(path).size > 20000; }
  ok(pdfOk, 'PDF de la quittance généré (fichier PDF valide, document bilingue dessiné)');
  ok(/Document prêt/.test(await txt(p, 'body')) && /السلام عليكم/.test(await txt(p, 'body')), 'message d’envoi bilingue (WhatsApp / e-mail) proposé');
  await clickModalBtn(p, 'Fermer');
  // Relances
  await p.click('.ig-tabs button:has-text("Relances")'); await p.waitForTimeout(500);
  ok(/Impayés à relancer/.test(await txt(p, '.page')), 'Relances : liste des impayés avec niveau');
  // Documents
  await go(p, 'documents');
  ok(/QU-2026-0001/.test(await txt(p, '.page')) && /envoy/.test(await txt(p, '.page')), 'Documents : archive numérotée');
  // Outils
  await go(p, 'outils');
  ok(/Révision des loyers/.test(await txt(p, '.page')) && /Régularisation des charges/.test(await txt(p, '.page')), 'Outils : révision et régularisation');
  await p.click('.ig-tabs button:has-text("Régularisation")'); await p.waitForTimeout(500);
  ok(/Dépenses récupérables/.test(await txt(p, '.page')), 'régularisation : calcul affiché');
  // Locataires : fiche
  await go(p, 'locataires');
  await p.click('table.ig-tbl tbody tr'); await p.waitForTimeout(500);
  ok(/Échéances \(12 derniers mois\)/.test(await txt(p, 'body')) && /Documents/.test(await txt(p, 'body')), 'Locataires : fiche (coordonnées, échéances, documents)');
  await p.keyboard.press('Escape');
  // ancien lien « Loyers »
  await go(p, 'loyers');
  ok(p.url().endsWith('#/finances'), 'l’ancien écran « Loyers » redirige vers Finances');
  await go(p, 'settings');
  ok(/Bailleur \(documents\)/.test(await txt(p, '.page')), 'Paramètres : coordonnées du bailleur pour les documents');
  ok(!p.errs.length, 'aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
{
  console.log('—— iPhone');
  const { ctx, p } = await open(devices['iPhone 14']);
  const tabs = await p.$$eval('.tabbar > *', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
  ok(tabs.join('|') === 'Bureau|Finances||Locations|Plus', 'iPhone : Bureau, Finances, +, Locations, Plus', tabs.join('|'));
  await go(p, 'finances');
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'iPhone : pas de débordement horizontal');
  await p.screenshot({ path: '/tmp/immo-gestion-m.png' });
  ok(!p.errs.length, 'iPhone : aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
