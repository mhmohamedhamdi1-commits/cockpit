// Bout en bout de la brique Vigie sur la VRAIE base DEV, avec un compte de test jetable (supprimé à la fin).
// N'utilise PAS Alpha Vantage (instrument de test fictif « E2ETEST.PAR » inséré puis supprimé) : aucun budget consommé.
//   COCKPIT_ENV=dev node tests/e2e-vigie.mjs
//   node tests/e2e-vigie.mjs --prod-readonly   (prod : vérifie seulement que la fonction répond et refuse sans session — aucune écriture)
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { launch } from './browser.mjs';
import { loadEnv, apiKeys, SB_URL, ENV_NAME } from '../tools/cloud/lib.mjs';

const RO = process.argv.includes('--prod-readonly');
if (ENV_NAME !== 'dev' && !RO) { console.error('Refus : ce test écrit en base. Lancez-le avec COCKPIT_ENV=dev (ou --prod-readonly).'); process.exit(2); }
const env = loadEnv(); const keys = await apiKeys(env);
const SITE = `https://finance-mh${ENV_NAME === 'dev' ? '-dev' : ''}.pages.dev`;
let ok = 0, ko = 0;
const step = async (name, fn) => { try { await fn(); ok++; console.log('✅', name); } catch (e) { ko++; console.log('❌', name, '—', String(e.message).split('\n')[0]); } };

if (RO) {
  await step('fonction « vigie » déployée : refuse un appel sans session (401)', async () => {
    const r = await fetch(`${SB_URL}/functions/v1/vigie`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: keys.publishable }, body: '{"action":"etat"}' });
    assert.equal(r.status, 401, `statut ${r.status}`);
  });
  await step('tâche planifiée refusée sans secret (403)', async () => {
    const r = await fetch(`${SB_URL}/functions/v1/vigie`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: keys.publishable }, body: '{"action":"cron"}' });
    assert.equal(r.status, 403);
  });
  await step('site : la brique Vigie est publiée (module et style)', async () => {
    for (const f of ['/js/views/vigie.js', '/css/vigie.css', '/js/vigie/orders-core.js']) { const r = await fetch(SITE + f); assert.equal(r.status, 200, f); }
    assert.match(await (await fetch(SITE + '/js/edition.js')).text(), /'vigie'/);
  });
  console.log(`\n${ok}/${ok + ko} contrôles réussis (prod, lecture seule)`); process.exit(ko ? 1 : 0);
}

function totp(secret, t = Date.now()) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))); const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = crypto.createHmac('sha1', key).update(ctr).digest(); const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const admin = createClient(SB_URL, keys.service, { auth: { persistSession: false } });
const email = `e2e-vigie-${crypto.randomBytes(3).toString('hex')}@cockpit.test`, password = crypto.randomBytes(18).toString('base64url');
const { data: cu, error: ce } = await admin.auth.admin.createUser({ email, password, email_confirm: true }); if (ce) throw ce;
const uid = cu.user.id;
const client = createClient(SB_URL, keys.publishable, { auth: { persistSession: false } });
await client.auth.signInWithPassword({ email, password });
const { data: f } = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'e2e' });
let lastCode = totp(f.totp.secret);
await client.auth.mfa.challengeAndVerify({ factorId: f.id, code: lastCode });
const fresh = async () => { let c = totp(f.totp.secret); while (c === lastCode) { await new Promise((r) => setTimeout(r, 1000)); c = totp(f.totp.secret); } lastCode = c; return c; };
console.log('Compte de test :', email, '· DEV');

const call = async (action, body = {}, cl = client) => {
  const { data, error } = await cl.functions.invoke('vigie', { body: { action, ...body } });
  if (error) { let j = {}; try { j = await error.context.json(); } catch { /* */ } const e = new Error(j.error || error.message); e.code = j.code; e.status = error.context?.status; throw e; }
  return data;
};
const SYM = 'E2ETEST.PAR';
let orderId, hash;
try {
  await step('état : initialisation (liste de suivi par défaut) et clé Alpha Vantage configurée côté serveur', async () => {
    const r = await call('etat');
    assert.ok(r.ok && r.cleConfiguree, JSON.stringify(r));
    const { data } = await client.from('vigie_watchlist').select('symbol');
    assert.ok(data.length >= 9 && data.some((w) => w.symbol === 'CW8.PAR'));
  });
  await step('sans double authentification (aal1) : appel refusé (403)', async () => {
    const c2 = createClient(SB_URL, keys.publishable, { auth: { persistSession: false } });
    await c2.auth.signInWithPassword({ email, password });
    await assert.rejects(call('etat', {}, c2), (e) => e.status === 403 || /MFA/.test(e.message));
  });
  await step('aucune écriture directe possible depuis le navigateur (RLS)', async () => {
    const { error } = await client.from('vigie_cash').insert({ user_id: uid, type: 'depot', amount: 1, day: '2026-12-01' });
    assert.ok(error, 'insertion directe acceptée !');
  });
  // Instrument fictif + 120 séances (aucun appel Alpha Vantage)
  const days = []; for (let t = Date.now() - 86400000; days.length < 120; t -= 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) days.unshift(d.toISOString().slice(0, 10)); }
  await admin.from('vigie_instruments').upsert({ symbol: SYM, name: 'Instrument de test E2E', type: 'action', exchange: 'Test', last_fetch_at: new Date().toISOString() });
  await admin.from('vigie_bars').upsert(days.map((d, i) => { const c = 50 + i * 0.05 + Math.sin(i / 4); return { symbol: SYM, day: d, o: c, h: c * 1.01, l: c * 0.99, c, v: 2e6 }; }));
  await admin.from('vigie_watchlist').upsert({ user_id: uid, symbol: SYM });
  await step('versement déclaré', async () => { await call('versement', { type: 'depot', amount: 10000 }); const { data } = await client.from('vigie_cash').select('amount'); assert.equal(Number(data[0].amount), 10000); });
  await step('proposition demandée : version figée + empreinte, statut « propose »', async () => {
    const r = await call('proposer', { symbol: SYM }); orderId = r.id;
    const { data: o } = await client.from('vigie_orders').select('*').eq('id', orderId).single();
    const { data: v } = await client.from('vigie_order_versions').select('*').eq('order_id', orderId).single();
    hash = v.hash; assert.equal(o.status, 'propose'); assert.equal(v.payload.symbol, SYM); assert.match(v.payload.refQuoteLabel, /Clôture/);
  });
  await step('acceptation : refusée si l\'empreinte ne correspond pas', async () => { await assert.rejects(call('accepter', { id: orderId, versionHash: 'faux' }), (e) => e.code === 'VERSION'); });
  await step('acceptation : un double envoi ne produit qu\'une acceptation', async () => {
    const rs = await Promise.allSettled([call('accepter', { id: orderId, versionHash: hash }), call('accepter', { id: orderId, versionHash: hash })]);
    assert.equal(rs.filter((x) => x.status === 'fulfilled').length, 1, JSON.stringify(rs.map((x) => x.reason?.code)));
    const { data: a } = await client.from('vigie_approvals').select('*').eq('order_id', orderId); assert.equal(a.length, 1);
  });
  await step('exécution saisie : partielle puis totale', async () => {
    const { data: v } = await client.from('vigie_order_versions').select('payload').eq('order_id', orderId).single();
    const q = v.payload.qty; const px = v.payload.limitPrice;
    if (q > 1) assert.equal((await call('execution', { id: orderId, qty: 1, price: px, fees: 1 })).status, 'partiel');
    assert.equal((await call('execution', { id: orderId, qty: q > 1 ? q - 1 : 1, price: px, fees: 0 })).status, 'execute');
    const { data: o } = await client.from('vigie_orders').select('filled_qty').eq('id', orderId).single(); assert.equal(Number(o.filled_qty), q);
  });
  await step('saisie directe : vente supérieure à la position refusée, vente valide acceptée', async () => {
    await assert.rejects(call('saisie', { symbol: SYM, side: 'vente', qty: 100000, price: 50 }), (e) => e.code === 'QTY');
    const r = await call('saisie', { symbol: SYM, side: 'vente', qty: 1, price: 55, fees: 0.5, confirm: true }); assert.equal(r.status, 'execute');
  });
  await step('comparaison avec un relevé : écart de liquidités détecté', async () => { const r = await call('releve', { cash: 1 }); assert.equal(r.ecarts[0].type, 'liquidités'); });
  await step('données isolées : aucune donnée Finance créée pour ce compte', async () => { const { count } = await admin.from('tx').select('id', { count: 'exact', head: true }).eq('user_id', uid); assert.equal(count, 0); });
  await step('interface publiée (finance-mh-dev) : brique Vigie affichée après connexion, sans erreur', async () => {
    const b = await launch(); const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } }); const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(SITE + '/'); await p.waitForSelector('input[type=email]', { timeout: 30000 });
    await p.fill('input[type=email]', email); await p.fill('input[type=password]', password); await p.click('button[type=submit]');
    await p.waitForSelector('input.otp'); await p.fill('input.otp', await fresh()); await p.waitForSelector('.page .card', { timeout: 30000 });
    await p.goto(SITE + '/#/vigie'); await p.waitForSelector('.vg-tabs', { timeout: 30000 }); await p.waitForTimeout(1500);
    const t = await p.$eval('.page', (e) => e.innerText);
    await p.screenshot({ path: '/tmp/e2e-vigie.png', fullPage: true });
    await b.close();
    assert.match(t, /Vigie propose, vous décidez/); assert.ok(!errs.length, errs.join(' | '));
  });
} finally {
  await admin.auth.admin.deleteUser(uid).catch(() => {});
  await admin.from('vigie_instruments').delete().eq('symbol', SYM);
  const { count } = await admin.from('vigie_orders').select('id', { count: 'exact', head: true }).eq('user_id', uid);
  console.log(`Nettoyage : compte supprimé, instrument de test supprimé, ordres restants pour ce compte : ${count}`);
}
console.log(`\n${ok}/${ok + ko} contrôles réussis`);
process.exit(ko ? 1 : 0);
