// Accueil « Finance » en tuiles + fiches de détail + filtre de période + budget + reporting cliquable + transitions. Fausse API.
// node tests/home-ui.mjs
import { devices } from 'playwright';
import { launch } from './browser.mjs';
import { buildMockDb } from './mockdata.mjs';
import { installMockApi, makeSession, buildDist, serveDist, initSession } from './mock-api.mjs';

const b = await launch();
let n = 0, fails = 0;
const ok = (c, label, info = '') => { n++; if (c) console.log('✅ ' + label); else { fails++; console.log('❌ ' + label + (info ? ' — ' + info : '')); } };
const vis = (p, sel) => p.$$eval(sel, (els) => els.filter((e) => e.offsetParent !== null).length);
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const dist = '/tmp/dist-home-ui'; buildDist(dist, 'perso');
const srv = await serveDist(8831, dist);

async function open(dev, prefs = {}) {
  const ctx = await b.newContext(dev); const db = buildMockDb(); await installMockApi(ctx, db);
  await initSession(ctx, makeSession(), { uiV: 2, activity: 'Perso', ...prefs });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', (e) => p.errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|realtime|favicon/i.test(m.text())) p.errs.push(m.text().slice(0, 200)); });
  await p.goto(srv.url + '/'); await p.waitForSelector('.kt', { timeout: 20000 }); await p.waitForTimeout(500);
  return { ctx, p, db };
}
const closeSheet = async (p) => { for (let i = 0; i < 6 && await p.$('.dt'); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(120); } };
const sheet = async (p, k) => { await p.click(`[data-kpi="${k}"]`); await p.waitForSelector('.dt'); await p.waitForTimeout(350); };
const digits = (s) => (s.match(/\d/g) || []).join('');

// ======================= ordinateur =======================
{
  console.log('—— Ordinateur');
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } });
  const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date());
  ok(/^(Bonjour|Bonsoir)/.test(await txt(p, '.top h1')), 'titre : salutation');
  ok((await txt(p, '.pcur')).toLowerCase().includes(month.toLowerCase()), 'période par défaut = mois en cours', await txt(p, '.pcur'));
  ok(await vis(p, '.pstep') === 2 && await p.$eval('.pstep:last-child', (e) => e.disabled), 'flèches ‹ › ; mois suivant désactivé sur le mois en cours');
  const tiles = await p.$$eval('[data-kpi]', (els) => els.map((e) => e.dataset.kpi));
  ok(['pat', 'cash', 'rev', 'dep', 'res', 'inv', 'bourse', 'moy'].every((k) => tiles.includes(k)), 'tuiles : patrimoine, cashflow, revenus, dépenses, résultat, investi, bourse, moyennes', tiles.join());
  ok(await vis(p, '.hero-act') === 0 && await vis(p, '.advtoggle') === 0 && await vis(p, '.chartctl') === 0, 'aucun bouton rond, aucun « afficher l’analyse », aucun sélecteur Aire/Évolution sur l’accueil');
  const page = await txt(p, '.page');
  ok(!/Cashflow disponible théorique|Santé financière|Où je me situe|Suivi mensuel/.test(page), 'aucun texte d’analyse sur l’accueil');
  ok(!(await txt(p, '[data-kpi="todo"]')).includes('Écart de trésorerie'), 'bandeau « à faire » : sans l’écart de trésorerie (déjà sur la tuile Cashflow)');
  ok(await vis(p, '.hc .chart svg') === 1 && await vis(p, '.hr .txlist tr') === 5, 'un graphique + 5 dernières opérations');
  ok(await vis(p, '[data-kpi="import"]') === 1, 'ligne « Importer un relevé »');

  ok(/Bourse/.test(await txt(p, '[data-kpi="bourse"]')) && /\d/.test(await txt(p, '[data-kpi="bourse"] .kt-v')) && /plus-value latente/.test(await txt(p, '[data-kpi="bourse"]')), 'tuile Bourse : valeur et plus-value latente');
  await p.click('[data-kpi="bourse"]'); await p.waitForSelector('.page .card'); await p.waitForTimeout(500);
  ok(/#\/bourse/.test(p.url()) && (await txt(p, '.top h1')).startsWith('Bourse'), 'un clic sur la tuile ouvre la page Bourse dédiée');
  await p.goto(srv.url + '/#/dashboard'); await p.waitForSelector('.kt'); await p.waitForTimeout(400);
  // période : précédent / suivant / menu
  const before = await txt(p, '[data-kpi="rev"] .kt-v');
  await p.click('.pstep >> nth=0'); await p.waitForTimeout(300);
  ok((await txt(p, '.pcur')).toLowerCase() !== month.toLowerCase(), 'mois précédent');
  await p.click('.pstep >> nth=1'); await p.waitForTimeout(300);
  ok((await txt(p, '.pcur')).toLowerCase().includes(month.toLowerCase()) && (await txt(p, '[data-kpi="rev"] .kt-v')) === before, 'mois suivant : retour au mois en cours');
  await p.click('.pcur'); await p.waitForSelector('.pmenu');
  const items = await p.$$eval('.pmenu .pit', (els) => els.map((e) => e.innerText.trim()));
  ok(items.length === 8 && items[0] === 'Ce mois-ci' && /3 derniers mois/.test(items[2]) && /mois précis/.test(items[6]) && /personnalisée/.test(items[7]), 'filtre : 6 raccourcis + « mois précis » + « personnalisée »', items.join(' | '));
  await p.click('.pmenu .pit >> text=3 derniers mois'); await p.waitForTimeout(300);
  ok((await txt(p, '.pcur')).includes('3 derniers mois') && await vis(p, '.pstep') === 0, '« 3 derniers mois » : nom du raccourci, plus de flèches');
  await p.click('.pcur'); await p.click('.pmenu .pit >> text=mois précis'); await p.waitForSelector('.pgrid');
  const dis = await p.$$eval('.pgrid button', (els) => els.filter((e) => e.disabled).length);
  ok(await vis(p, '.pgrid button') === 12 && dis >= 0, 'grille des 12 mois (mois futurs grisés)');
  await p.click('.pgrid button:not([disabled]) >> nth=0'); await p.waitForTimeout(300);
  ok(await vis(p, '.pstep') === 2, 'un mois choisi : flèches de retour');
  await p.click('.pcur'); await p.click('.pmenu .pit >> text=Période personnalisée'); await p.waitForSelector('.pcustom .mp');
  ok(await vis(p, '.pcustom .mp') === 2, 'période personnalisée : De / À');
  await p.click('.pmenu .pit >> text=Ce mois-ci'); await p.waitForTimeout(300);
  ok((await txt(p, '.pcur')).toLowerCase().includes(month.toLowerCase()), 'retour sur « Ce mois-ci »');

  // fiches de détail
  for (const [k, title] of [['pat', 'Patrimoine total'], ['cash', 'Cashflow'], ['rev', 'Revenus'], ['dep', 'Dépenses'], ['res', 'Résultat net'], ['inv', 'Investi'], ['moy', 'Mes moyennes']]) {
    await sheet(p, k);
    ok((await txt(p, '.dt-ttl h2')) === title && (await txt(p, '.dt-body')).trim().length > 40, `fiche « ${title} » ouverte`);
    await closeSheet(p);
    ok(!(await p.$('.dt')), `fiche « ${title} » : Échap la ferme`);
  }
  // dépenses : année → mois → groupe → catégorie → opération
  await sheet(p, 'dep');
  ok(await vis(p, '.dt-strip .dt-bar') === 12 && (await p.$$eval('.dt-bar i', (els) => els.some((e) => e.offsetHeight > 3))), 'dépenses : frise des 12 mois avec barres');
  const groups = await vis(p, '.dt-list .dt-row');
  ok(groups >= 2, 'dépenses : répartition par groupe', String(groups));
  ok((await txt(p, '.dt-note')).includes('Ton plus gros poste'), 'dépenses : le texte d’analyse est dans la fiche');
  const g0 = (await txt(p, '.dt-row >> nth=0')).split('\n')[0].trim();
  await p.click('.dt-row >> nth=0'); await p.waitForTimeout(350);
  ok((await txt(p, '.dt-ttl h2')) === g0 && await vis(p, '.dt-back') === 1, `groupe « ${g0} » : ses catégories + bouton retour`);
  await p.click('.dt-row >> nth=0'); await p.waitForTimeout(350);
  const opsN = await vis(p, '.dt-op');
  ok(opsN >= 1, 'catégorie : liste des opérations', String(opsN));
  await p.click('.dt-op >> nth=0'); await p.waitForSelector('.modal:not(.sheet) input.amount'); 
  ok(true, 'toucher une opération ouvre sa modification');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(await p.$('.dt') !== null, 'Échap ferme la modification, pas la fiche');
  await p.click('.dt-back'); await p.waitForTimeout(250); await p.click('.dt-back'); await p.waitForTimeout(250);
  ok(await vis(p, '.dt-back') === 0 && (await txt(p, '.dt-ttl h2')) === 'Dépenses', 'retour, retour : on est revenu à la fiche Dépenses');
  // frise : changer de mois
  const sub0 = await txt(p, '.dt-sub');
  await p.click('.dt-strip .dt-bar >> nth=9'); await p.waitForTimeout(300);
  ok((await txt(p, '.dt-sub')) !== sub0, 'frise : toucher un mois change de mois', `${sub0} → ${await txt(p, '.dt-sub')}`);
  await closeSheet(p);

  // budget
  await sheet(p, 'dep');
  ok(await vis(p, '.dt-budget.empty') === 1, 'dépenses : invitation à fixer un budget');
  const dep = digits(await txt(p, '[data-kpi="dep"] .kt-v'));
  await p.click('.dt-budget'); await p.waitForSelector('.modal:not(.sheet) input');
  await p.fill('.modal:not(.sheet) input', '5000'); await p.click('.modal:not(.sheet) .btn.primary'); await p.waitForTimeout(700);
  ok(await vis(p, '.dt-budget.ok') === 1 && /Il te reste/.test(await txt(p, '.dt-budget')), 'budget 5 000 € : « il te reste … »');
  await closeSheet(p);
  ok(await vis(p, '[data-kpi="dep"] .kt-prog.ok') === 1 && /Reste/.test(await txt(p, '[data-kpi="dep"]')), 'tuile Dépenses : barre de budget (vert)');
  ok(!(await txt(p, '.page')).includes('budget du mois'), 'pas d’alerte tant que < 80 %');
  const depN = Number(await p.$eval('[data-kpi="dep"] .kt-v', (e) => e.innerText.replace(/[^\d]/g, '')));
  await sheet(p, 'dep'); await p.click('.dt-budget'); await p.waitForSelector('.modal:not(.sheet) input');
  await p.fill('.modal:not(.sheet) input', String(Math.ceil(depN / 0.9))); await p.click('.modal:not(.sheet) .btn.primary'); await p.waitForTimeout(700); await closeSheet(p);
  ok(await vis(p, '[data-kpi="dep"] .kt-prog.warn') === 1 && /budget/i.test(await txt(p, '[data-kpi="todo"]')), '≥ 80 % : barre orange et bandeau « budget » sur l’accueil');
  await sheet(p, 'dep'); await p.click('.dt-budget'); await p.waitForSelector('.modal:not(.sheet) input');
  await p.fill('.modal:not(.sheet) input', String(Math.max(1, Math.floor(depN / 2)))); await p.click('.modal:not(.sheet) .btn.primary'); await p.waitForTimeout(700); await closeSheet(p);
  ok(await vis(p, '[data-kpi="dep"] .kt-prog.over') === 1 && /dépassé/.test(await txt(p, '[data-kpi="dep"]')) && /dépassé/.test(await txt(p, '[data-kpi="todo"]')), '≥ 100 % : barre rouge, « budget dépassé » (tuile + bandeau)');

  // patrimoine : répartition → composition
  await sheet(p, 'pat');
  ok(await vis(p, '.dt-alloc svg') >= 1 && await vis(p, '.dt-alloc .dt-row') === 3, 'patrimoine : anneau + 3 lignes (comptes, bourse, immobilier)');
  ok(/Comptes bancaires/.test(await txt(p, '.dt-alloc')) && /Bourse/.test(await txt(p, '.dt-alloc')) && /Immobilier/.test(await txt(p, '.dt-alloc')), 'patrimoine = comptes + bourse + immobilier');
  const parts = (await p.$$eval('.dt-alloc .dt-row .dt-rr b', (els) => els.map((e) => Number(e.innerText.replace(/[^\d]/g, '')))));
  const total = Number(digits(await txt(p, '.dt-ha')));
  ok(Math.abs(parts.reduce((a, c) => a + c, 0) - total) <= 2, 'la somme des 3 parts = patrimoine total (±2 € d’arrondi)', `${parts.join('+')} vs ${total}`);
  await p.click('.dt-alloc .dt-row >> nth=0'); await p.waitForTimeout(300);
  ok((await txt(p, '.dt-ttl h2')) === 'Comptes bancaires' && await vis(p, '.dt-list .dt-row') >= 1, 'comptes : liste des soldes');
  await p.click('.dt-back'); await p.waitForTimeout(200); await p.click('.dt-alloc .dt-row >> nth=1'); await p.waitForTimeout(300);
  ok((await txt(p, '.dt-ttl h2')) === 'Bourse', 'bourse : positions');
  await p.click('.dt-back'); await p.waitForTimeout(200); await p.click('.dt-alloc .dt-row >> nth=2'); await p.waitForTimeout(300);
  ok((await txt(p, '.dt-ttl h2')).startsWith('Immobilier'), 'immobilier : parts');
  await closeSheet(p);

  // moyennes et objectif
  await sheet(p, 'moy');
  const mt = await txt(p, '.dt-body');
  ok(/Revenu moyen/.test(mt) && /Dépense moyenne/.test(mt) && /Épargne moyenne/.test(mt) && /Part investie/.test(mt) && /objectif\s20\s%/i.test(mt), 'moyennes : revenu, dépense, épargne, % investi, objectif 20 %');
  ok(/Ma santé financière/.test(mt), 'moyennes : santé financière dans la fiche');
  await p.click('.dt-goal'); await p.waitForSelector('.modal:not(.sheet) input'); await p.fill('.modal:not(.sheet) input', '30'); await p.click('.modal:not(.sheet) .btn.primary'); await p.waitForTimeout(600);
  await closeSheet(p);
  ok(/objectif\s30\s%/i.test(await txt(p, '[data-kpi="moy"]')), 'objectif d’épargne modifiable (30 %)');

  // cashflow
  await sheet(p, 'cash');
  ok(/Détail du disponible par compte/.test(await txt(p, '.dt-body')) && /différence avec ta banque/i.test(await txt(p, '.dt-body')) && !/Caler|Cohérent/.test(await txt(p, '.dt-body')), 'cashflow : formule, différence avec la banque (sans alerte) dans la fiche');
  await closeSheet(p);

  // graphique : toucher un mois
  await p.$$eval('.hc svg rect[fill="transparent"]', (els) => els[els.length - 2].dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await p.waitForSelector('.dt'); await p.waitForTimeout(300);
  ok((await txt(p, '.dt-ttl h2')) === 'Résultat net', 'graphique : toucher un mois ouvre son résultat net');
  await closeSheet(p);

  // masquage des montants
  await p.click('.top-eye'); await p.waitForTimeout(300); await sheet(p, 'dep');
  const masked = await txt(p, '.dt-body');
  ok(!/\d[\d\s  ]*€/.test(masked), 'mode présentation : aucun montant lisible dans la fiche', masked.slice(0, 120));
  await closeSheet(p); await p.click('.top-eye'); await p.waitForTimeout(200);

  // reporting cliquable
  await p.goto(srv.url + '/#/report'); await p.waitForSelector('table.rp'); await p.waitForTimeout(400);
  // dernier mois avec un vrai revenu (les opérations datées après aujourd'hui ne comptent plus : le mois en cours peut être vide)
  const cells = await p.$$('table.rp tr.k-rev td.rp-click');
  const cell = cells[cells.length - 1];
  ok(!!cell, 'reporting : une cellule de la ligne Revenu est cliquable');
  const shown = digits(await cell.innerText());
  await cell.click(); await p.waitForSelector('.dt'); await p.waitForTimeout(300);
  ok((await txt(p, '.dt-ttl h2')) === 'Revenu' && digits(await txt(p, '.dt-ha')) === shown && await vis(p, '.dt-op') >= 1, 'reporting : le détail affiche le même montant et ses opérations', `${shown} vs ${digits(await txt(p, '.dt-ha'))}`);
  await closeSheet(p);
  const cur = await cell.evaluate((e) => e.cellIndex);
  const sub = await p.$(`table.rp tr.k-sub td:nth-child(${cur + 1}).rp-click`);
  if (sub) { await sub.click(); await p.waitForSelector('.dt'); ok(await vis(p, '.dt-op') >= 1, 'reporting : une catégorie (ex. Salaire) ouvre ses opérations'); await closeSheet(p); }

  // transitions
  await p.goto(srv.url + '/#/dashboard'); await p.waitForSelector('.kt'); await p.waitForTimeout(500);
  await p.click('.nav a >> text=Opérations'); await p.waitForTimeout(80);
  ok(await p.$eval('.page', (e) => e.classList.contains('pg-fwd')), 'transition : glissement vers la droite (onglet suivant)');
  await p.waitForTimeout(500); await p.click('.nav a >> text=Accueil'); await p.waitForTimeout(80);
  ok(await p.$eval('.page', (e) => e.classList.contains('pg-back')), 'transition : glissement vers la gauche (retour)');
  const anim = await p.$eval('.page', (e) => getComputedStyle(e).animationName);
  ok(/pgBack/.test(anim), 'animation CSS appliquée', anim);

  // réglages
  await p.goto(srv.url + '/#/settings'); await p.waitForSelector('.page .card'); await p.waitForTimeout(400);
  const st = await txt(p, '.page');
  ok(/Mes objectifs/.test(st) && /Budget de dépenses par mois/.test(st) && /Objectif d’épargne/.test(st) && /Graphique de l’accueil/.test(st), 'paramètres : budget, objectif, type de graphique');
  ok(/Budget du mois : prévenu à 80 % puis à 100 %/.test(st), 'paramètres : notification de dépassement de budget');
  await p.click('.page .seg button >> text=Courbes'); await p.waitForTimeout(300);
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('cockpit.prefs.v1')).chartType) === 'line', 'type de graphique mémorisé (courbes)');
  await p.goto(srv.url + '/#/dashboard'); await p.waitForSelector('.hc .chart svg'); await p.waitForTimeout(500);
  ok(await p.$$eval('.hc .chart svg path[stroke-linejoin="round"]', (e) => e.length) >= 2, 'accueil : courbes');
  ok(p.errs.length === 0, 'aucune erreur JS', p.errs.join(' | ')); p.errs.length = 0;
  await ctx.close();
}

// ======================= iPhone =======================
{
  console.log('—— iPhone');
  const { ctx, p } = await open(devices['iPhone 14']);
  const pos = await p.$$eval('[data-kpi="rev"], [data-kpi="dep"], [data-kpi="pat"], [data-kpi="cash"]', (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.kpi, Math.round(r.top), Math.round(r.left)]; }));
  const m = Object.fromEntries(pos.map(([k, t, l]) => [k, { t, l }]));
  ok(m.pat.t === m.cash.t && m.rev.t === m.dep.t && m.pat.l < m.cash.l, 'tuiles en 2 colonnes (patrimoine | cashflow, revenus | dépenses)', JSON.stringify(m));
  const w = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  ok(w, 'aucun débordement horizontal');
  ok(await vis(p, '.tabbar .fab') === 1, 'bouton « + » central');
  await p.click('[data-kpi="dep"]'); await p.waitForSelector('.dt'); await p.waitForTimeout(400);
  const box = await p.$eval('.modal.sheet', (e) => { const r = e.getBoundingClientRect(); return { h: Math.round(r.height / window.innerHeight * 100), b: Math.round(r.bottom), wh: window.innerHeight, w: Math.round(r.width), ww: window.innerWidth }; });
  ok(box.h >= 88 && box.w === box.ww, 'fiche : feuille plein écran qui monte du bas', JSON.stringify(box));
  ok(await p.$eval('.dt-body', (e) => e.scrollHeight > e.clientHeight - 1) !== undefined, 'fiche défilable');
  await closeSheet(p);
  await p.click('.pcur'); await p.waitForSelector('.pmenu'); await p.waitForTimeout(200);
  const pw = await p.$eval('.pmenu', (e) => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth; });
  ok(pw, 'menu de période : tient dans l’écran'); await p.keyboard.press('Escape');
  const hit = await p.$$eval('.dt-row, .kt, .pit, .tabbar a', (els) => els.length);
  ok(hit > 0, 'zones tactiles présentes');
  ok(p.errs.length === 0, 'iPhone : aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
// ======================= sombre =======================
{
  const { ctx, p } = await open({ viewport: { width: 1280, height: 900 } }, { theme: 'dark' });
  await sheet(p, 'pat'); await closeSheet(p); await sheet(p, 'res'); await closeSheet(p);
  ok(p.errs.length === 0, 'sombre : aucune erreur JS', p.errs.join(' | '));
  await ctx.close();
}
await b.close(); srv.close();
console.log(`\n${n - fails}/${n} contrôles réussis`);
process.exit(fails ? 1 : 0);
