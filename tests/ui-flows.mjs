// Parcours de recette automatisés (fausse API, aucune base réelle) : les retours de Alex, un par un, sur Finance (perso) et Finance Immo.
//   node tests/ui-flows.mjs      → affiche ✅ / ❌ par contrôle ; code de sortie 1 s'il y a un échec
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, sessionInit, initSession } from './mock-api.mjs';

// Deux applications publiées : Finance (perso) et Finance Immo (immo), chacune construite et servie séparément
buildDist('/tmp/dist-flows-perso', 'perso'); buildDist('/tmp/dist-flows-immo', 'immo');
const SRV = { perso: await serveDist(8797, '/tmp/dist-flows-perso'), immo: await serveDist(8798, '/tmp/dist-flows-immo') };
let srv = SRV.perso;
const b = await launch();
let fails = 0, n = 0;
const ok = (cond, label, extra = '') => { n++; if (!cond) fails++; console.log(`${cond ? '✅' : '❌'} ${label}${!cond && extra ? ' — ' + extra : ''}`); };

async function session(opts = {}, prefs = {}) {
  srv = SRV[opts.edition || 'perso'];
  const ctx = await b.newContext(opts.device || { viewport: { width: 1440, height: 1000 } });
  const db = opts.db || buildMockDb();
  const api = await installMockApi(ctx, db);
  await initSession(ctx, makeSession(), { lang: 'fr', displayCur: 'EUR', ...prefs });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|realtime|Failed to fetch|favicon|status of 4/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.page .card', { timeout: 20000 });
  return { ctx, p, db, api };
}
const go = async (p, r, wait = 600) => { await p.goto(`${srv.url}/#/${r}`); await p.waitForTimeout(wait); };
const text = (p, sel) => p.$$eval(sel, (els) => els.map((e) => e.textContent)).catch(() => []);

try {
  // ---------- Finance Immo : carte agrandie (ni flou, ni voile orphelin après un rafraîchissement) ----------
  {
    const { ctx, p } = await session({ edition: 'immo' }, { uiMode: 'complet' });
    await go(p, 'loyers', 900);
    await p.click('.card .maxbtn >> nth=0'); await p.waitForTimeout(300);
    ok(await p.$('.card.maxed'), '2. carte agrandie');
    ok(await p.evaluate(() => getComputedStyle(document.body, '::after').content === 'none' || getComputedStyle(document.body, '::after').content === 'normal'), '2. aucun voile flou sur la page');
    ok(await p.evaluate(() => !document.querySelector('.card.maxed') || getComputedStyle(document.querySelector('.card.maxed')).backdropFilter === 'none'), '2. la carte n\'est pas floutée');
    await p.evaluate(async () => { const m = await import('/js/state.js'); m.emit(); m.emit(); });   // la synchro redessine l'écran
    await p.waitForTimeout(500);
    ok(await p.$('.card.maxed'), '2. la carte reste agrandie après un rafraîchissement de l\'écran');
    ok(await p.evaluate(() => document.body.classList.contains('has-max')), '2. état cohérent après rafraîchissement');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    ok(!(await p.$('.card.maxed')) && await p.evaluate(() => !document.body.classList.contains('has-max')), '2. Échap referme proprement');
    await p.click('.card .maxbtn >> nth=0'); await p.goto(`${srv.url}/#/ops`); await p.waitForTimeout(400);
    ok(await p.evaluate(() => !document.body.classList.contains('has-max') && !document.querySelector('.card.maxed')), '2. changer d\'écran referme la carte');
    ok(!p.errs.length, '2. aucune erreur JS', p.errs.join('|')); await ctx.close();
  }
  // ---------- Finance : cashflow, différence avec la banque, sans alerte ; ajustement = vraie opération ----------
  {
    const { ctx, p } = await session();
    await p.click('[data-kpi="cash"]'); await p.waitForSelector('.dt-body');
    const t0 = await p.$eval('.dt-body', (e) => e.innerText);
    ok(!/Cohérent|Écart/.test(t0) && /différence avec ta banque/i.test(t0), 'cashflow : différence affichée, sans alerte ni verdict');
    await p.click('.dt-body button:has-text("d’ajustement")'); await p.waitForSelector('.modal:not(.sheet)');
    await p.click('.modal:not(.sheet) button:has-text("Ajouter")'); await p.waitForTimeout(1200);
    const t1 = await p.$eval('.dt-body', (e) => e.innerText).catch(() => '');
    ok(!/d’ajustement de/.test(t1), 'cashflow : après l’ajustement, plus de bouton d’ajustement', t1.slice(0, 200));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    await p.goto(p.url().replace(/#.*$/, '') + '#/ops'); await p.waitForTimeout(700);
    ok((await p.$eval('.page', (e) => e.innerText)).includes('Ajustement'), 'l’ajustement est une vraie opération (visible dans Opérations)');
    ok(!p.errs.length, 'cashflow : aucune erreur JS', p.errs.join('|')); await ctx.close();
  }
  // ---------- Finance : santé financière dans la fiche des moyennes, score expliqué ----------
  {
    const { ctx, p } = await session();
    await p.click('[data-kpi="moy"]'); await p.waitForSelector('.dt-body'); await p.waitForTimeout(400);
    const hb = await p.$eval('.dt-body', (e) => e.innerText);
    ok(/Ma santé financière/.test(hb), '1. santé financière dans la fiche des moyennes');
    await p.click('.dt-body button:has-text("Comprendre mon score")'); await p.waitForSelector('.modal:not(.sheet)');
    const mt = await p.$eval('.modal:not(.sheet)', (e) => e.textContent);
    ok(/Comment est calculé ton score de \d+ \/ 100/.test(mt) && mt.includes('vert') && mt.includes('Pour gagner des points'), '4. le score est expliqué (formule, indicateurs, gains)');
    ok(!p.errs.length, '1. aucune erreur JS', p.errs.join('|')); await ctx.close();
  }
  // ---------- Finance : d'anciennes lignes « Entreprise » ne comptent jamais ----------
  {
    const db = buildMockDb();
    const base = db.tx.find((t) => t.activite === 'Perso');
    db.tx.push({ ...base, id: crypto.randomUUID(), activite: 'Entreprise', projet_id: null, sens: 'Revenu', categorie: 'Prestations', montant: 500000, montant_eur: 500000, nature: 'Courant', date: new Date().toISOString().slice(0, 10), periode: new Date().toISOString().slice(0, 7) });
    const { ctx, p } = await session({ db });
    const rev = (await p.$eval('[data-kpi="rev"] .kt-v', (e) => e.textContent)).replace(/\D/g, '');
    ok(parseInt(rev || '0', 10) < 100000, '16. une ligne Entreprise résiduelle n\'est pas additionnée aux revenus', rev);
    await go(p, 'ops', 500);
    ok(!(await p.$eval('.page', (e) => e.innerText)).includes('Prestations'), '16. elle n\'apparaît pas dans Opérations');
    ok(!p.errs.length, '16. aucune erreur JS', p.errs.join('|')); await ctx.close();
  }
  // ---------- Finance Immo ----------
  {
    const { ctx, p, db } = await session({ edition: 'immo' }, { uiMode: 'complet' });
    await go(p, 'loyers', 900);
    const titles = await text(p, '.page > .card > header h2, .page > .row2 .card > header h2');
    const iGrid = titles.findIndex((t) => /Suivi des loyers/.test(t)), iLots = titles.findIndex((t) => /^Lots$/.test(t.trim()));
    ok(iLots > iGrid && iLots === titles.length - 1, '8. les lots sont en fin de page, plus au début', titles.join('|'));
    ok(!(await p.$('.pbar ~ .pdetail .catgrid')) && !(await p.$('.pdetail .catgrid')), '8. plus de lots dans l\'en-tête du projet');
    ok(titles.some((t) => /Comptes entre associés/.test(t)), '5. comptes entre associés affichés');
    const assoc = await p.$eval('.card:has(h2:text("Comptes entre associés"))', (e) => e.textContent);
    ok(/Alex/.test(assoc) && /Julie/.test(assoc) && /doit/.test(assoc) && /Peut retirer maintenant/.test(assoc), '5. qui doit quoi à qui + retrait maximum');
    ok(titles.some((t) => /Capital récupéré/.test(t)), '6. capital récupéré');
    const cap = await p.$eval('.card:has(h2:text("Capital récupéré"))', (e) => e.textContent);
    ok(/Retour complet/.test(cap) && /20(3|4)\d/.test(cap), '6. projection : année de retour du capital', cap.slice(0, 200));
    ok(titles.some((t) => /Analyses et recommandations/.test(t)), '11. analyses et recommandations');
    const kp = await p.$eval('.kpis', (e) => e.textContent);
    ok(/Taux d’occupation/.test(kp) && /\d+,\d\s%/.test(kp), '12. taux d\'occupation sur la période', kp.slice(0, 160));
    ok(!!(await p.$('button:has-text("Relancer")') || await p.$('button:has-text("Message")')), '9. bouton message / relance sur les locataires');
    // message
    const btn = (await p.$('.card:has(h2:text("Locataires")) button:has-text("Message")')) || (await p.$('.card:has(h2:text("Locataires")) button:has-text("Relancer")'));
    await btn.click(); await p.waitForSelector('.modal textarea');
    const mm = await p.$eval('.modal', (e) => e.textContent);
    ok(/WhatsApp/.test(mm) && /SMS/.test(mm) && /Type de message/.test(mm), '9. message WhatsApp / SMS avec modèles');
    await p.selectOption('.modal select', 'echeance'); await p.waitForTimeout(150);
    ok((await p.$eval('.modal textarea', (e) => e.value)).length > 20, '9. modèle de message chargé');
    await p.keyboard.press('Escape');
    // 19. lot : code incrémental
    await p.click('.card:has(h2:text("Lots")) button:has-text("Ajouter un lot")'); await p.waitForSelector('.modal');
    const ph = await p.$eval('.modal input[placeholder^="automatique"]', (e) => e.placeholder);
    ok(/automatique \(\d+\)/.test(ph), '19. le code du prochain lot est annoncé', ph);
    await p.fill('.modal input[placeholder^="ex. 2"]', 'Studio terrasse'); await p.click('.modal button:has-text("Enregistrer")'); await p.waitForTimeout(900);
    const newLot = db.lots.find((l) => l.nom === 'Studio terrasse');
    ok(newLot && /^\d+$/.test(newLot.code), '19. lot créé avec un code automatique', JSON.stringify(newLot && newLot.code));
    ok((await text(p, '.card:has(h2:text("Lots")) .cat')).some((t) => t.includes('Studio terrasse') && t.includes(newLot.code)), '19. le lot apparaît avec son code');
    // 7. suppression d'un projet : double confirmation
    await p.click('.pchip.add'); await p.waitForSelector('.modal'); await p.fill('.modal input[placeholder^="ex. Immeuble"]', 'Projet test'); await p.click('.modal button:has-text("Enregistrer")'); await p.waitForTimeout(800);
    await p.click('.pdetail button:has-text("Modifier")'); await p.waitForSelector('.modal');
    await p.click('.modal button:has-text("Supprimer")'); await p.waitForSelector('.modal:has-text("Supprimer le projet")');
    await p.click('.modal:has-text("Supprimer le projet") button:has-text("Continuer")'); await p.waitForSelector('.modal:has-text("Dernière confirmation")');
    const del = await p.$('.modal:has-text("Dernière confirmation") button:has-text("Supprimer définitivement")');
    ok(await del.isDisabled(), '7. 2ᵉ confirmation : bouton bloqué tant que le nom n\'est pas recopié');
    await p.fill('.modal:has-text("Dernière confirmation") input', 'projet test'); await p.waitForTimeout(100);
    ok(!(await del.isDisabled()), '7. nom recopié : suppression possible');
    await del.click(); await p.waitForTimeout(800);
    ok(db.projets.find((x) => x.nom === 'Projet test').deleted_at, '7. projet supprimé après la double confirmation');
    ok(!p.errs.length, 'immobilier : aucune erreur JS', p.errs.join('|')); await ctx.close();
  }
  // ---------- Finance : patrimoine, devises, confidentialité ----------
  {
    const { ctx, p } = await session();
    await go(p, 'wealth', 800);
    ok((await p.$eval('.page', (e) => e.textContent)).includes('Portefeuille de bourse') || (await p.$eval('.page', (e) => e.textContent)).includes('Ma bourse'), '15. la bourse est ajoutée automatiquement au patrimoine');
    ok((await p.$eval('.page', (e) => e.textContent)).includes('Répartition du patrimoine'), '20. répartition du patrimoine par classe d\'actifs');
    for (const [cur, sym] of [['USD', '$'], ['GBP', '£'], ['CHF', 'CHF']]) {
      await p.click('.acctbtn'); await p.waitForSelector('.acctmenu'); await p.selectOption('.acctmenu .prefsel[title="Devise d’affichage"]', cur); await p.mouse.click(5, 5); await p.waitForTimeout(500);
      await go(p, 'dashboard', 500);
      const t = await p.$eval('[data-kpi="pat"] .kt-v', (e) => e.textContent);
      ok(t.includes(sym), `18. devise d'affichage ${cur}`, t);
    }
    await p.click('.acctbtn'); await p.waitForSelector('.acctmenu'); await p.selectOption('.acctmenu .prefsel[title="Devise d’affichage"]', 'EUR'); await p.mouse.click(5, 5);
    await p.click('.top [data-eye]'); await p.waitForTimeout(200);
    ok(await p.evaluate(() => document.body.classList.contains('privacy')), '20. mode confidentialité (montants masqués)');
    await p.click('.top [data-eye]');
    // saisie en USD
    await p.keyboard.press('n'); await p.waitForSelector('.modal');
    const curs = await text(p, '.modal .amount-row .seg button');
    ok(['€', 'MAD', '$', '£', 'CHF'].every((c) => curs.includes(c)), '18. saisie : EUR, MAD, USD, GBP, CHF', curs.join(','));
    await p.keyboard.press('Escape');
    ok(!p.errs.length, 'patrimoine : aucune erreur JS', p.errs.join('|')); await ctx.close();
  }
  // ---------- iPhone : chaque édition ----------
  for (const [edition, routes] of [['perso', ['dashboard', 'report', 'wealth', 'bourse']], ['immo', ['immo', 'loyers', 'report']]]) {
    const { ctx, p } = await session({ device: devices['iPhone 14'], edition });
    for (const r of routes) { await go(p, r, 700); ok(!(await p.$('.page pre')), `iPhone ${edition} : ${r} s'affiche`); }
    ok(!p.errs.length, `iPhone ${edition} : aucune erreur JS`, p.errs.join('|')); await ctx.close();
  }
} catch (e) { fails++; console.log('❌ ÉCHEC DU SCÉNARIO :', e.message.split('\n').slice(0, 3).join(' | ')); }
await b.close(); SRV.perso.close(); SRV.immo.close();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
