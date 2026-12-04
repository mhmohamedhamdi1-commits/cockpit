// Bout en bout des applications Finance (perso) et Finance Pro (projets) publiées, avec la vraie base et un compte de TEST jetable
// (données fictives restaurées, tout est supprimé à la fin). Vérifie aussi Cockpit : mêmes données entre les trois applications.
//   COCKPIT_ENV=dev COCKPIT_XLSX=… node tests/e2e-editions.mjs        (prod : sans COCKPIT_ENV)
import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { devices } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { launch } from './browser.mjs';
import { loadEnv, apiKeys, sql, SB_URL, serviceHeaders, ENV_NAME } from '../tools/cloud/lib.mjs';
import { parseWorkbook } from '../app/js/xlsxio.js';

const S = ENV_NAME === 'dev' ? '-dev' : '';
const URLS = { perso: `https://finance-mh${S}.pages.dev`, pro: `https://finance-pro-mh${S}.pages.dev`, immo: `https://finance-immo-mh${S}.pages.dev`, full: ENV_NAME === 'dev' ? 'https://cockpit-finances-dev.pages.dev' : 'https://cockpit-finances.pages.dev' };
const env = loadEnv(); const keys = await apiKeys(env);
const results = [];
const step = async (name, fn) => { try { await fn(); results.push(['✅', name]); console.log('✅', name); } catch (e) { results.push(['❌', name, e.message]); console.log('❌', name, '\n   ', String(e.message).split('\n')[0]); for (const [i, pg] of pages.entries()) { try { await pg.screenshot({ path: `/tmp/e2e-ed-fail-${i}.png` }); } catch { /* fermée */ } } } };
function totp(secret, t = Date.now()) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))); const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = crypto.createHmac('sha1', key).update(ctr).digest(); const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const admin = createClient(SB_URL, keys.service, { auth: { persistSession: false } });
const email = `e2e-ed-${crypto.randomBytes(3).toString('hex')}@cockpit.test`, password = crypto.randomBytes(18).toString('base64url');
const { data: cu, error: ce } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (ce) throw ce;
const U = { id: cu.user.id, email, password };
const client = createClient(SB_URL, keys.publishable, { auth: { persistSession: false } });
await client.auth.signInWithPassword({ email, password });
const { data: f } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'e2e' }); U.secret = f.totp.secret;
await client.auth.mfa.challengeAndVerify({ factorId: f.id, code: totp(U.secret) });
const src = parseWorkbook(XLSX, fs.readFileSync(process.env.COCKPIT_XLSX || '/tmp/cockpit-sample/sample.xlsx'));
{ const r = await fetch(`${SB_URL}/rest/v1/rpc/ck_restore`, { method: 'POST', headers: serviceHeaders(keys.service), body: JSON.stringify({ p_uid: U.id, p_data: src.data, p_label: 'e2e' }) }); if (!r.ok) throw new Error(await r.text()); }
console.log('Compte de test :', email, '·', ENV_NAME);

const pages = []; let browser;
const tag = crypto.randomBytes(2).toString('hex');
// Un code TOTP ne sert qu'une fois : si le dernier code utilisé est encore valable, on attend la fenêtre de 30 s suivante (sinon la connexion échoue au hasard)
let lastCode = '';
async function freshCode() {
  let c = totp(U.secret);
  while (c === lastCode) { await new Promise((r) => setTimeout(r, 1000)); c = totp(U.secret); }
  lastCode = c; return c;
}
async function openApp(app, dev = { viewport: { width: 1360, height: 900 } }) {
  const ctx = await browser.newContext(dev); const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource: the server responded with a status of 40[14]/.test(m.text())) p.errors.push(m.text()); });
  pages.push(p);
  await p.goto(URLS[app] + '/'); await p.waitForSelector('input[type=email]', { timeout: 30000 });
  await p.fill('input[type=email]', U.email); await p.fill('input[type=password]', U.password); await p.click('button[type=submit]');
  await p.waitForSelector('input.otp'); await p.fill('input.otp', await freshCode()); await p.waitForSelector('.page .card', { timeout: 30000 });
  return { ctx, p };
}
const txt = (p, sel) => p.$eval(sel, (e) => e.innerText).catch(() => '');
const waitText = (p, t, timeout = 20000) => p.waitForFunction((x) => document.body.innerText.includes(x), t, { timeout });

try {
  browser = await launch();
  let F, P;
  await step('Finance : connexion (mot de passe + code), marque et icônes « Finance »', async () => {
    const mf = await (await fetch(URLS.perso + '/manifest.webmanifest')).json();
    assert.equal(mf.short_name, 'Finance'); assert.ok(mf.icons[0].src.includes('perso-'));
    assert.equal((await fetch(URLS.perso + mf.icons[0].src)).status, 200, 'icône publiée');
    F = await openApp('perso');
    assert.equal((await txt(F.p, '.side .brand')).trim(), 'Finance');
  });
  await step('Finance : accueil perso, menu avec Reporting, reporting façon Excel, aucune erreur', async () => {
    const t = await txt(F.p, '.page');
    assert.ok(/Patrimoine total/.test(t) && /Cashflow calculé/.test(t) && /Revenus/.test(t) && /Mes moyennes/.test(t), 'accueil perso');
    const nav = await F.p.$$eval('.nav > a', (els) => els.map((e) => e.textContent.trim().replace(/\d+$/, '')));
    assert.deepEqual(nav, ['Accueil', 'Reporting', 'Opérations', 'Importer un relevé', 'Patrimoine', 'Bourse', 'Automatismes', 'Paramètres']);
    await F.p.goto(URLS.perso + '/#/report'); await F.p.waitForSelector('table.rp');
    const rt = await txt(F.p, 'table.rp');
    assert.ok(['Revenu', 'Dépense totale', 'Résultat', 'CashFlow', 'Patrimoine', '% Épargne'].every((l) => rt.includes(l)), 'reporting perso');
    await F.p.screenshot({ path: '/tmp/e2e-ed-report.png' });
    assert.deepEqual(F.p.errors, []);
  });
  await step('Finance : opérations Perso uniquement ; saisie d’une dépense', async () => {
    await F.p.goto(URLS.perso + '/#/ops'); await F.p.waitForSelector('.txlist');
    const acts = await F.p.$$eval('.txlist .txav', (els) => [...new Set(els.map((e) => e.className.replace('txav', '').trim()))]);
    assert.deepEqual(acts, ['Perso'], 'activités affichées : ' + acts.join(','));
    await F.p.click('.side .btn.primary'); await F.p.waitForSelector('.modal input.amount');
    await F.p.fill('.modal input.amount', '7,50'); await F.p.click('.modal .catgrid .cat >> nth=0');
    await F.p.fill('.modal input[aria-label="Libellé"]', `E2E Finance ${tag}`); await F.p.click('.modal footer .btn.primary');
    await F.p.waitForSelector('.modal', { state: 'detached' });
    for (let i = 0; i < 20; i++) { const { data } = await client.from('tx').select('activite').eq('libelle', `E2E Finance ${tag}`); if (data && data.length) { assert.equal(data[0].activite, 'Perso'); return; } await new Promise((r) => setTimeout(r, 700)); }
    throw new Error('opération non enregistrée');
  });
  await step('Finance : patrimoine avec la bourse en lecture et relevés de soldes', async () => {
    await F.p.goto(URLS.perso + '/#/wealth'); await F.p.waitForSelector('.page .card');
    assert.ok(await F.p.$('button:has-text("Nouveau relevé")'));
    assert.deepEqual(F.p.errors, []);
  });
  await step('Finance : sauvegardes externes accessibles depuis la nouvelle adresse (CORS)', async () => {
    const r = await F.p.evaluate(async () => { const m = await import('/config.js'); if (!m.CONFIG.backupUrl || m.CONFIG.backupUrl.startsWith('__')) return 'absent'; const s = JSON.parse(Object.entries(localStorage).find(([k]) => k.includes('auth'))[1]); const x = await fetch(m.CONFIG.backupUrl + '/list', { headers: { Authorization: 'Bearer ' + s.access_token } }); return x.status; });
    assert.ok(r === 200 || r === 'absent', 'statut ' + r);
  });
  await step('Finance Pro : connexion, marque « Finance Pro », accueil des projets', async () => {
    const mf = await (await fetch(URLS.pro + '/manifest.webmanifest')).json();
    assert.equal(mf.short_name, 'Finance Pro');
    P = await openApp('pro');
    assert.equal((await txt(P.p, '.side .brand')).trim(), 'Finance Pro');
    await P.p.waitForSelector('.protile'); assert.equal((await P.p.$$('.protile')).length, 3);
    assert.ok((await txt(P.p, '.hero')).includes('Patrimoine global'));
  });
  await step('Finance Pro : fonctions serveur depuis la nouvelle adresse (cours, analystes, conseils)', async () => {
    await P.p.goto(URLS.pro + '/#/reco?tab=bourse'); await P.p.waitForSelector('.reco-stock, .reco-loading', { timeout: 30000 });
    await P.p.waitForFunction(() => document.body.innerText.includes('Actions à acheter') && !document.body.innerText.includes('Service des analystes indisponible'), null, { timeout: 60000 });
    const t = await txt(P.p, '.page');
    assert.ok(!/indisponible/.test(t), 'aucun service indisponible');
    assert.deepEqual(P.p.errors.filter((e) => /CORS|Access-Control/.test(e)), [], 'aucune erreur CORS');
  });
  await step('Finance Pro : sans immobilier (opérations entreprise seulement, lien vers Finance Immo)', async () => {
    await P.p.goto(URLS.pro + '/#/ops'); await P.p.waitForSelector('.page .card');
    const acts = await P.p.$$eval('.txlist .txav', (els) => [...new Set(els.map((e) => e.className.replace('txav', '').trim()))]);
    assert.ok(acts.every((a) => a === 'Entreprise'), 'activités : ' + acts.join(','));
    await P.p.goto(URLS.pro + '/'); await P.p.waitForSelector('.protile');
    assert.ok((await P.p.$eval('.protile >> nth=2', (e) => e.href)).startsWith(URLS.immo), 'lien vers Finance Immo');
  });
  let I;
  await step('Finance Immo : connexion, marque, accueil immobilier, reporting immobilier', async () => {
    const mf = await (await fetch(URLS.immo + '/manifest.webmanifest')).json();
    assert.equal(mf.short_name, 'Finance Immo'); assert.equal((await fetch(URLS.immo + mf.icons[0].src)).status, 200);
    I = await openApp('immo');
    assert.equal((await txt(I.p, '.side .brand')).trim(), 'Finance Immo');
    assert.ok(await I.p.$('[data-kpi="ipat"]') && await I.p.$('[data-kpi="iroi"]') && await I.p.$('[data-kpi="irend"]'), 'accueil investisseur : valeur nette, rendement, ROI');
    await I.p.goto(URLS.immo + '/#/report'); await I.p.waitForSelector('table.rp');
    const t = await txt(I.p, 'table.rp');
    assert.ok(/Revenu locatif/.test(t) && /Trésorerie du projet/.test(t), 'reporting immobilier');
    assert.deepEqual(I.p.errors, []);
  });
  await step('Finance Immo : saisie immobilière visible aussi dans Cockpit', async () => {
    await I.p.goto(URLS.immo + '/#/ops'); await I.p.waitForSelector('.page .card');
    await I.p.click('.side .btn.primary'); await I.p.waitForSelector('.modal input.amount');
    await I.p.fill('.modal input.amount', '321'); await I.p.click('.modal .catgrid .cat >> nth=0');
    await I.p.fill('.modal input[aria-label="Libellé"]', `E2E Pro ${tag}`); await I.p.click('.modal footer .btn.primary');
    await I.p.waitForSelector('.modal', { state: 'detached' });
    for (let i = 0; i < 20; i++) { const { data } = await client.from('tx').select('activite,devise').eq('libelle', `E2E Pro ${tag}`); if (data && data.length) { assert.equal(data[0].activite, 'Immobilier'); assert.equal(data[0].devise, 'MAD'); break; } await new Promise((r) => setTimeout(r, 700)); }
    const C = await openApp('full');
    await C.p.goto(URLS.full + '/#/ops'); await C.p.fill('input[type=search]', tag);
    await waitText(C.p, `E2E Pro ${tag}`); await waitText(C.p, `E2E Finance ${tag}`);
    await C.ctx.close();
  });
  await step('Finance Pro : la saisie immobilière n’y apparaît pas', async () => {
    await P.p.goto(URLS.pro + '/#/ops'); await P.p.waitForSelector('.page .card'); await P.p.waitForTimeout(1500);
    assert.ok(!(await txt(P.p, '.page')).includes(`E2E Pro ${tag}`));
  });
  await step('Finance : la saisie faite dans Finance Pro n’apparaît pas (immobilier)', async () => {
    await F.p.goto(URLS.perso + '/#/ops'); await F.p.fill('input[type=search]', tag); await F.p.waitForTimeout(1500);
    const t = await txt(F.p, '.page');
    assert.ok(t.includes(`E2E Finance ${tag}`) && !t.includes(`E2E Pro ${tag}`));
  });
  await step('iPhone : Finance, Finance Pro et Finance Immo s’affichent sans erreur', async () => {
    for (const app of ['perso', 'pro', 'immo']) {
      const { ctx, p } = await openApp(app, devices['iPhone 14']);
      await p.waitForSelector('.tabbar .fab');
      await p.screenshot({ path: `/tmp/e2e-ed-${app}-iphone.png` });
      assert.deepEqual(p.errors, [], app);
      await ctx.close();
    }
  });
  await step('Notifications : chaque application est reconnue par le serveur (abonnement rattaché)', async () => {
    const { error } = await client.from('push_subscriptions').insert({ endpoint: `https://example.invalid/${tag}`, p256dh: 'x', auth: 'y', label: 'e2e', app: 'immo' });
    assert.ok(!error, error && error.message);
    const { data } = await client.from('push_subscriptions').select('app').eq('endpoint', `https://example.invalid/${tag}`);
    assert.equal(data[0].app, 'immo');
    const bad = await client.from('push_subscriptions').insert({ endpoint: `https://example.invalid/x${tag}`, p256dh: 'x', auth: 'y', label: 'e2e', app: 'autre' });
    assert.ok(bad.error, 'application inconnue refusée');
  });
} catch (e) { results.push(['❌', 'Erreur fatale', e.message]); console.error(e); } finally {
  if (browser) await browser.close().catch(() => {});
  await sql(env, `delete from public.change_log where user_id = '${U.id}'; delete from public.restore_points where user_id = '${U.id}'; delete from public.notif_log where user_id = '${U.id}';`);
  await admin.auth.admin.deleteUser(U.id);
  const left = await sql(env, `select count(*)::int n from public.tx where user_id = '${U.id}'`);
  console.log(`Nettoyage : compte de test supprimé (${left[0].n} ligne restante)`);
}
const bad = results.filter((r) => r[0] === '❌').length;
console.log(`\n${results.length - bad}/${results.length} tests réussis`);
process.exit(bad ? 1 : 0);
