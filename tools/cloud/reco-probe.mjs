// Vérification en conditions réelles des fonctions « bourse » (analystes, idées, IPO) et « conseil » (assistant IA)
// avec un compte de TEST jetable (supprimé à la fin). DEV uniquement : COCKPIT_ENV=dev node tools/cloud/reco-probe.mjs
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { loadEnv, apiKeys, SB_URL, ENV_NAME } from './lib.mjs';

if (ENV_NAME !== 'dev') { console.error('Refusé : ce script ne tourne que sur DEV (COCKPIT_ENV=dev).'); process.exit(1); }
const env = loadEnv(); const keys = await apiKeys(env);
const admin = createClient(SB_URL, keys.service, { auth: { persistSession: false } });
function totp(secret, t = Date.now()) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = ''; for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = crypto.createHmac('sha1', key).update(ctr).digest(); const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}
const email = `probe-${crypto.randomBytes(3).toString('hex')}@cockpit.test`, password = crypto.randomBytes(18).toString('base64url');
const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
if (error) throw error;
try {
  const c = createClient(SB_URL, keys.publishable, { auth: { persistSession: false } });
  await c.auth.signInWithPassword({ email, password });
  const { data: f } = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'probe' });
  await c.auth.mfa.challengeAndVerify({ factorId: f.id, code: totp(f.totp.secret) });
  const call = async (fn, body) => { const t = Date.now(); const { data, error: e } = await c.functions.invoke(fn, { body }); let msg = e && e.message; if (e && e.context) { try { msg = (await e.context.json()).error || msg; } catch { /* */ } } return { data, err: msg, ms: Date.now() - t }; };
  const a = await call('bourse', { action: 'analysts', symbols: ['MC.PA', 'AIR.PA', 'AAPL', 'CW8.PA'] });
  console.log('analysts', a.ms + ' ms', a.err || (a.data.items || []).map((x) => `${x.symbole} n=${x.nbAnalystes} m=${x.recoMoyenne} cible=${x.cible} prix=${x.prix}`).join(' | '));
  const i = await call('bourse', { action: 'ideas' });
  console.log('ideas', i.ms + ' ms', i.err || `${(i.data.items || []).length}/${i.data.total} complet=${i.data.complet}`);
  const i2 = await call('bourse', { action: 'ideas' });
  console.log('ideas (2e appel)', i2.ms + ' ms', i2.err || `${(i2.data.items || []).length}/${i2.data.total} complet=${i2.data.complet}`);
  const p = await call('bourse', { action: 'ipos' });
  console.log('ipos', p.ms + ' ms', p.err || `récentes=${p.data.recentes.length} à venir=${p.data.aVenir.length} déposées=${p.data.deposees.length} ex=${(p.data.recentes[0] || {}).nom} perf=${(p.data.recentes[0] || {}).perf}`);
  const s = await call('conseil', { action: 'status' });
  console.log('conseil status', s.err || JSON.stringify(s.data.config));
  const bad = await call('conseil', { action: 'save', fournisseur: 'gemini', cle: 'pas-une-cle' });
  console.log('conseil save (clé invalide)', bad.err);
  const fake = await call('conseil', { action: 'save', fournisseur: 'gemini', cle: 'AIzaSyFAKEFAKEFAKEFAKEFAKEFAKEFAKE12' });
  console.log('conseil save (clé inexistante)', fake.err);
  const ask = await call('conseil', { action: 'ask', question: 'test' });
  console.log('conseil ask sans clé', ask.err);
  const { data: rows } = await c.from('ia_config').select('fournisseur,a_cle');
  console.log('ia_config visible', JSON.stringify(rows));
  const { error: e2 } = await c.from('ia_config').select('cle');
  console.log('lecture de la clé refusée :', !!e2);
} finally {
  await admin.auth.admin.deleteUser(u.user.id);
  console.log('Compte de test supprimé');
}
