// Bout en bout de la brique Vigie sur la VRAIE base DEV, avec un compte de test jetable (supprimé à la fin).
// Interroge la vraie source de cotations depuis le serveur (balayage complet forcé une fois).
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
    for (const f of ['/js/views/vigie.js', '/css/vigie.css', '/js/vigie/orders-core.js', '/js/vigie/skills/opportunities.js']) { const r = await fetch(SITE + f); assert.equal(r.status, 200, f); }
    assert.match(await (await fetch(SITE + '/js/views/vigie.js')).text(), /analyse tout le marché/);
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
let orderId;
try {
  await step('état : initialisation du compte Vigie', async () => { const r = await call('etat'); assert.ok(r.ok, JSON.stringify(r)); });
  await step('sans double authentification (aal1) : appel refusé (403)', async () => {
    const c2 = createClient(SB_URL, keys.publishable, { auth: { persistSession: false } });
    await c2.auth.signInWithPassword({ email, password });
    await assert.rejects(call('etat', {}, c2), (e) => e.status === 403 || /MFA/.test(e.message));
  });
  await step('aucune écriture directe possible depuis le navigateur (RLS)', async () => {
    const { error } = await client.from('vigie_cash').insert({ user_id: uid, type: 'depot', amount: 1, day: '2026-12-01' });
    assert.ok(error, 'insertion directe acceptée !');
  });
  let quotes;
  await step('cours en direct depuis le serveur (sans clé) : AAPL, MC.PA, indices, taux de change', async () => {
    const r = await call('cours', { symbols: ['AAPL', 'MC.PA', '^GSPC'] }); quotes = Object.fromEntries(r.cours.map((q) => [q.symbol, q]));
    assert.ok(quotes.AAPL?.price > 0 && quotes['MC.PA']?.price > 0 && quotes['^GSPC']?.price > 0, JSON.stringify(Object.keys(quotes)));
    assert.match(quotes.AAPL.label, /Temps réel|Marché fermé|Différé/); assert.ok(r.fx.USD > 0.5 && r.fx.USD < 1.5);
  });
  await step('balayage complet du marché depuis le serveur : univers US + Europe, analyse, journal', async () => {
    const r = await call('analyser');
    if (r.deja) return;   // un balayage vient d'avoir lieu
    assert.ok(r.universe > 1000, `univers ${r.universe}`); assert.ok(r.candidates > 0);
    console.log(`   → ${r.universe} actions, ${r.candidates} candidats, ${r.opportunities} opportunités, ${r.proposals} proposition(s), ${Math.round(r.duration_ms / 1000)} s, ${r.errors.length} incident(s)`);
    const { data: open } = await client.from('vigie_orders').select('symbol,analysis').eq('status', 'propose');
    const us = open.filter((o) => o.analysis?.region === 'us').length, monde = open.filter((o) => o.analysis?.region && o.analysis.region !== 'us').length;
    console.log(`   → propositions ouvertes pour le compte : ${us} actions américaines, ${monde} reste du monde`);
    assert.ok(us >= 15 && monde >= 5, `quotas non atteints : ${us} US, ${monde} monde`);
    assert.ok(open.every((o) => o.analysis?.score != null && o.analysis?.confianceLabel && o.analysis?.resume), 'confiance ou résumé manquant');
    const { data } = await client.from('vigie_scans').select('*').order('at', { ascending: false }).limit(1); assert.ok(data.length === 1);
  });
  await step('versement déclaré', async () => { await call('versement', { type: 'depot', amount: 10000 }); });
  // proposition à valider : une vraie si le balayage en a créé, sinon une proposition de test (AAPL)
  let { data: props } = await client.from('vigie_orders').select('id,symbol').eq('status', 'propose');
  if (!props.length) {
    const { data: o } = await admin.from('vigie_orders').insert({ user_id: uid, status: 'propose', version: 1, origin: 'proposition', symbol: 'AAPL', reasons: { synthese: 'Test e2e' }, analysis: { kind: 'achat', score: 70 }, expires_at: new Date(Date.now() + 3600e3).toISOString() }).select('id').single();
    await admin.from('vigie_order_versions').insert({ order_id: o.id, user_id: uid, version: 1, hash: 'e2e', payload: { symbol: 'AAPL', name: 'Apple', currency: 'USD', side: 'achat', qty: 2, type: 'limite', limitPrice: quotes.AAPL.price, refPrice: quotes.AAPL.price, fx: 0.9 } });
    props = [{ id: o.id, symbol: 'AAPL' }];
  }
  orderId = props[0].id;
  await step('validation d\'une opportunité avec la quantité réellement achetée (devise + taux enregistrés)', async () => {
    const { data: v } = await client.from('vigie_order_versions').select('payload').eq('order_id', orderId).single();
    const r = await call('valider', { id: orderId, qty: 2, price: v.payload.refPrice, fees: 1 }); assert.equal(r.status, 'execute');
    const { data: f } = await client.from('vigie_fills').select('*').eq('order_id', orderId).single();
    assert.equal(Number(f.qty), 2); assert.equal(f.currency, v.payload.currency); assert.ok(Number(f.fx) > 0);
    await assert.rejects(call('valider', { id: orderId, qty: 2, price: 1 }), (e) => /statut|traitée/.test(e.message));
  });
  await step('rejet d\'une opportunité', async () => {
    const { data: o } = await admin.from('vigie_orders').insert({ user_id: uid, status: 'propose', version: 1, origin: 'proposition', symbol: 'MSFT', reasons: {}, analysis: { kind: 'achat' }, expires_at: new Date(Date.now() + 3600e3).toISOString() }).select('id').single();
    await admin.from('vigie_order_versions').insert({ order_id: o.id, user_id: uid, version: 1, hash: 'e2e2', payload: { symbol: 'MSFT', side: 'achat', qty: 1, currency: 'USD', refPrice: 1 } });
    assert.equal((await call('rejeter', { id: o.id })).status, 'refuse');
  });
  await step('saisie d\'un titre déjà détenu par son symbole (NVDA, taux de change du jour de l\'achat)', async () => {
    const d = new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10);
    const r = await call('saisie', { symbol: 'NVDA', side: 'achat', qty: 1, price: 100, fees: 1, day: d, confirm: true }); assert.equal(r.currency, 'USD'); assert.ok(r.fx > 0.5 && r.fx < 1.5);
    await assert.rejects(call('saisie', { symbol: 'ZZZZZZQ', side: 'achat', qty: 1, price: 1 }), (e) => e.code === 'SYMBOL');
    await assert.rejects(call('saisie', { symbol: 'NVDA', side: 'vente', qty: 50, price: 100 }), (e) => e.code === 'QTY');
  });
  await step('comparaison avec un relevé : écart détecté', async () => { const r = await call('releve', { cash: 1 }); assert.equal(r.ecarts[0].type, 'liquidités'); });
  await step('données isolées : aucune donnée Finance créée pour ce compte', async () => { const { count } = await admin.from('tx').select('id', { count: 'exact', head: true }).eq('user_id', uid); assert.equal(count, 0); });
  await step('interface publiée : brique Vigie (opportunités, cours en direct) après connexion, sans erreur', async () => {
    const b = await launch(); const ctx = await b.newContext({ viewport: { width: 1360, height: 900 } }); const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(SITE + '/'); await p.waitForSelector('input[type=email]', { timeout: 30000 });
    await p.fill('input[type=email]', email); await p.fill('input[type=password]', password); await p.click('button[type=submit]');
    await p.waitForSelector('input.otp'); await p.fill('input.otp', await fresh()); await p.waitForSelector('.page .card', { timeout: 30000 });
    await p.goto(SITE + '/#/vigie'); await p.waitForSelector('.vg-tabs', { timeout: 30000 }); await p.waitForTimeout(6000);
    const t = await p.$eval('.page', (e) => e.innerText);
    await p.click('.vg-tabs button:has-text("Positions")'); await p.waitForTimeout(2500);
    const pos = await p.$eval('.page', (e) => e.innerText);
    await p.screenshot({ path: '/tmp/e2e-vigie.png', fullPage: true });
    await b.close();
    assert.match(t, /analyse tout le marché/); assert.match(pos, /NVDA/); assert.match(t, /cours à \d/); assert.ok(!errs.length, errs.join(' | '));
  });
} finally {
  await admin.auth.admin.deleteUser(uid).catch(() => {});
  const { count } = await admin.from('vigie_orders').select('id', { count: 'exact', head: true }).eq('user_id', uid);
  console.log(`Nettoyage : compte supprimé, ordres restants pour ce compte : ${count}`);
}
console.log(`\n${ok}/${ok + ko} contrôles réussis`);
process.exit(ko ? 1 : 0);
