#!/usr/bin/env node
// Déploiement (base, fonctions, authentification, sauvegarde externe). Les SITES (Finance, Finance Immo) sont publiés par Cloudflare Pages
// à chaque `git push` (build : tools/cloud/pages-build.mjs) : plus de déploiement direct du site depuis ce script.
//   node tools/cloud/deploy.mjs supabase   base (schéma, règles, tâches planifiées), fonctions de notifications et de cours, authentification
//   node tools/cloud/deploy.mjs worker     sauvegarde externe chiffrée (Cloudflare Worker + KV)
//   node tools/cloud/deploy.mjs auth       réglages d'authentification seuls (adresses autorisées, MFA, inscriptions)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import * as webpush from 'web-push';
import { execSync } from 'node:child_process';
import { ROOT, REF, SB_URL, ENV_NAME, k, loadEnv, setEnv, need, mgmt, sql, apiKeys, cf, randomB64, randomHex } from './lib.mjs';

const env = loadEnv();
const log = (...a) => console.log('•', ...a);
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function ensureGenerated() {
  if (!env.VAPID_PUBLIC_KEY) {
    const vk = webpush.generateVAPIDKeys();
    setEnv('VAPID_PUBLIC_KEY', vk.publicKey); setEnv('VAPID_PRIVATE_KEY', vk.privateKey);
    env.VAPID_PUBLIC_KEY = vk.publicKey; env.VAPID_PRIVATE_KEY = vk.privateKey;
    log('Clés VAPID (notifications) générées');
  }
  if (!env.CRON_SECRET) { env.CRON_SECRET = randomHex(24); setEnv('CRON_SECRET', env.CRON_SECRET); }
  if (!env.BACKUP_KEY) { env.BACKUP_KEY = randomB64(32); setEnv('BACKUP_KEY', env.BACKUP_KEY); log('Clé de chiffrement des sauvegardes générée (BACKUP_KEY dans .env : à recopier dans ton gestionnaire de mots de passe)'); }
}

function run(cmd, args, extraEnv = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...extraEnv } });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} a échoué (${r.status})`);
}

async function publishableKey() {
  if (env[k('SUPABASE_PUBLISHABLE_KEY')]) return env[k('SUPABASE_PUBLISHABLE_KEY')];
  if (env.COCKPIT_TEST_KEY) return env.COCKPIT_TEST_KEY;
  need(env, 'SUPABASE_ACCESS_TOKEN');
  const pk = (await apiKeys(env)).publishable;
  setEnv(k('SUPABASE_PUBLISHABLE_KEY'), pk); env[k('SUPABASE_PUBLISHABLE_KEY')] = pk;
  return pk;
}

// Adresses des deux applications (même base) : Finance (perso) et Finance Immo ; la première sert d'adresse « principale » (liens d'authentification, CORS)
const APP_ORIGINS = ENV_NAME === 'dev'
  ? ['https://finance-mh-dev.pages.dev', 'https://finance-immo-mh-dev.pages.dev']
  : ['https://finance-mh.pages.dev', 'https://finance-immo-mh.pages.dev'];
// Inscriptions FERMÉES par défaut ; COCKPIT_SIGNUP_LOCKED=0 (dans .env) pour les rouvrir temporairement
const signupLocked = () => env[k('COCKPIT_SIGNUP_LOCKED')] !== '0';

// ---------------------------------------------------------------- Supabase
async function deploySupabase() {
  need(env, 'SUPABASE_ACCESS_TOKEN');
  ensureGenerated();
  const keys = await apiKeys(env);
  if (!env[k('SUPABASE_PUBLISHABLE_KEY')]) { setEnv(k('SUPABASE_PUBLISHABLE_KEY'), keys.publishable); env[k('SUPABASE_PUBLISHABLE_KEY')] = keys.publishable; }
  for (const f of ['0001_schema.sql', '0002_logic.sql', '0004_accounts.sql', '0005_projets.sql', '0006_bourse.sql', '0007_v3.sql', '0008_actus.sql', '0009_reco.sql', '0010_editions.sql', '0011_immo_app.sql']) { await sql(env, read('supabase/migrations/' + f)); log('Migration', f); }
  await sql(env, "notify pgrst, 'reload schema'");   // l'API REST découvre les nouvelles tables tout de suite
  await sql(env, `do $$ begin
    if exists (select 1 from vault.secrets where name = 'cockpit_cron_secret') then
      perform vault.update_secret((select id from vault.secrets where name = 'cockpit_cron_secret'), '${env.CRON_SECRET}');
    else perform vault.create_secret('${env.CRON_SECRET}', 'cockpit_cron_secret', 'Appel planifié de la fonction rappels'); end if; end $$;`);
  await sql(env, read('supabase/migrations/0003_platform.sql').replace('__FUNCTION_URL__', `${SB_URL}/functions/v1/rappels`));
  log('Migration 0003_platform.sql (temps réel, tâches planifiées)');
  // 0012 passe EN DERNIER : les anciennes migrations (rejouées à chaque déploiement) recréent des objets que 0012 supprime à nouveau
  for (const f of ['0012_two_apps.sql', '0013_category_codes.sql']) { await sql(env, read('supabase/migrations/' + f)); log('Migration', f); }
  // Vigie : brique indépendante (tables vigie_*, tâche planifiée après la clôture de Paris)
  await sql(env, read('supabase/migrations/0014_vigie.sql').replace('__VIGIE_URL__', `${SB_URL}/functions/v1/vigie`));
  log('Migration 0014_vigie.sql (brique Vigie)');
  await mgmt(env, 'POST', `/v1/projects/${REF}/secrets`, [
    { name: 'VAPID_PUBLIC_KEY', value: env.VAPID_PUBLIC_KEY }, { name: 'VAPID_PRIVATE_KEY', value: env.VAPID_PRIVATE_KEY },
    { name: 'CRON_SECRET', value: env.CRON_SECRET }, { name: 'CK_SERVICE_KEY', value: keys.service },
    { name: 'APP_URL', value: APP_ORIGINS[0] }, { name: 'APP_ORIGINS', value: APP_ORIGINS.join(',') }, { name: 'VAPID_CONTACT', value: env.COCKPIT_CONTACT || 'cockpit@example.com' },
    ...(vigieKey() ? [{ name: 'VIGIE_AV_KEY', value: vigieKey() }] : []),
  ]);
  if (!vigieKey()) log('⚠️  Clé Alpha Vantage absente : la brique Vigie ne pourra pas mettre les cours à jour');
  log('Secrets de la fonction enregistrés');
  const shared = path.join(ROOT, 'supabase/functions/_shared');
  fs.mkdirSync(shared, { recursive: true });
  for (const old of fs.readdirSync(shared)) fs.rmSync(path.join(shared, old), { force: true, recursive: true });   // copie propre : plus de modules supprimés de l'application
  for (const f of ['core.js', 'util.js', 'schema.js', 'roles.js']) fs.copyFileSync(path.join(ROOT, 'app/js', f), path.join(shared, f));
  fs.cpSync(path.join(ROOT, 'app/js/vigie'), path.join(shared, 'vigie'), { recursive: true, filter: (src) => !/[\\/]vigie[\\/](store|chart)\.js$/.test(src) });   // modules purs de Vigie (sans l'interface)
  for (const fn of ['rappels', 'bourse', 'vigie']) {
    run('npx', ['supabase', 'functions', 'deploy', fn, '--project-ref', REF, '--no-verify-jwt', '--use-api', '--yes'], { SUPABASE_ACCESS_TOKEN: env.SUPABASE_ACCESS_TOKEN });
    log(`Fonction « ${fn} » déployée`);
  }
  await authConfig(signupLocked());
}

// Clé Alpha Vantage de la brique Vigie : variable d'environnement, sinon fichier de secrets local de Vigie (droits 600)
function vigieKey() {
  if (process.env.VIGIE_AV_KEY) return process.env.VIGIE_AV_KEY;
  try {
    const f = path.join(os.homedir(), '.config/vigie/secrets.json');
    if (fs.statSync(f).mode & 0o077) return '';
    return JSON.parse(fs.readFileSync(f, 'utf8')).ALPHAVANTAGE_API_KEY || '';
  } catch { return ''; }
}

async function authConfig(lock) {
  const cur = await mgmt(env, 'GET', `/v1/projects/${REF}/config/auth`);
  const want = {
    site_url: APP_ORIGINS[0],
    uri_allow_list: APP_ORIGINS.flatMap((o) => [o, o + '/**']).join(','),
    mailer_autoconfirm: false,              // un compte créé (si les inscriptions sont rouvertes) doit confirmer son e-mail
    password_min_length: 12,
    mfa_totp_enroll_enabled: true,
    mfa_totp_verify_enabled: true,
    mfa_max_enrolled_factors: 10,
    disable_signup: !!lock,
  };
  const patch = Object.fromEntries(Object.entries(want).filter(([k]) => k in cur));
  await mgmt(env, 'PATCH', `/v1/projects/${REF}/config/auth`, patch);
  log(`Authentification configurée (inscriptions ${lock ? 'FERMÉES' : 'ouvertes'}, MFA TOTP, mot de passe ≥ 12)`);
}

// ---------------------------------------------------------------- Sauvegarde externe
async function deployWorker() {
  need(env, 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID', 'SUPABASE_ACCESS_TOKEN');
  ensureGenerated();
  const acc = env.CLOUDFLARE_ACCOUNT_ID, name = 'cockpit-backup';
  const nss = await cf(env, 'GET', `/accounts/${acc}/storage/kv/namespaces?per_page=100`);
  let ns = nss.find((n) => n.title === 'cockpit-backups');
  if (!ns) { ns = await cf(env, 'POST', `/accounts/${acc}/storage/kv/namespaces`, { title: 'cockpit-backups' }); log('Espace KV créé'); }
  let sub;
  try { sub = (await cf(env, 'GET', `/accounts/${acc}/workers/subdomain`)).subdomain; } catch { sub = null; }
  if (!sub) { sub = (await cf(env, 'PUT', `/accounts/${acc}/workers/subdomain`, { subdomain: `cockpit-${randomHex(3)}` })).subdomain; log('Sous-domaine workers.dev créé :', sub); }
  const dir = path.join(ROOT, 'tools/cloud/.worker');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'tools/cloud/backup-worker.js'), path.join(dir, 'index.js'));
  fs.writeFileSync(path.join(dir, 'wrangler.toml'), `name = "${name}"
main = "index.js"
compatibility_date = "2026-11-01"
workers_dev = true
[triggers]
crons = ["30 2 * * *"]
[[kv_namespaces]]
binding = "BACKUPS"
id = "${ns.id}"
[vars]
SUPABASE_URL = "${SB_URL}"
SUPABASE_PUBLISHABLE_KEY = "${await publishableKey()}"
APP_ORIGIN = "${APP_ORIGINS.join(',') || '*'}"
`);
  const cfEnv = { CLOUDFLARE_API_TOKEN: env.CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID: acc };
  spawnSync('npx', ['wrangler', 'deploy', '--config', path.join(dir, 'wrangler.toml')], { cwd: dir, stdio: 'inherit', env: { ...process.env, ...cfEnv } });
  const keys = await apiKeys(env);
  for (const [k, v] of [['SUPABASE_SERVICE_KEY', keys.service], ['BACKUP_KEY', env.BACKUP_KEY], ['RUN_SECRET', env.CRON_SECRET]]) {
    await cf(env, 'PUT', `/accounts/${acc}/workers/scripts/${name}/secrets`, { name: k, text: v, type: 'secret_text' });
  }
  const url = `https://${name}.${sub}.workers.dev`;
  if (env[k('COCKPIT_BACKUP_URL')] !== url) { setEnv(k('COCKPIT_BACKUP_URL'), url); env[k('COCKPIT_BACKUP_URL')] = url; }
  log('Sauvegarde externe déployée :', url, '(chaque nuit à 02:30 UTC)');
}

// ---------------------------------------------------------------- Garde-fou production
function guardProd(cmd) {
  if (ENV_NAME !== 'prod' || process.argv.includes('--force')) return;
  let branch = '', dirty = '';
  try { branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: ROOT }).toString().trim(); dirty = execSync('git status --porcelain', { cwd: ROOT }).toString().trim(); } catch { /* hors git (CI) */ return; }
  if (branch !== 'release') { console.error(`PRODUCTION : déploiement refusé depuis la branche « ${branch} ». Utilise la branche release (ou COCKPIT_ENV=dev pour le développement).`); process.exit(3); }
  if (dirty) { console.error('PRODUCTION : des modifications ne sont pas commitées. Commite-les avant de déployer.'); process.exit(3); }
}
console.log(`▶ Environnement : ${ENV_NAME.toUpperCase()} (Supabase ${REF})`);

// ---------------------------------------------------------------- Main
const cmd = process.argv[2];
guardProd(cmd);
const steps = { supabase: deploySupabase, worker: deployWorker, auth: async () => authConfig(signupLocked()),
  lock: async () => { setEnv(k('COCKPIT_SIGNUP_LOCKED'), '1'); env[k('COCKPIT_SIGNUP_LOCKED')] = '1'; await authConfig(true); },
  unlock: async () => { setEnv(k('COCKPIT_SIGNUP_LOCKED'), '0'); env[k('COCKPIT_SIGNUP_LOCKED')] = '0'; await authConfig(false); } };
if (!steps[cmd]) { console.log('Usage : [COCKPIT_ENV=dev] node tools/cloud/deploy.mjs supabase|worker|auth|lock|unlock [--force]'); process.exit(1); }
steps[cmd]().catch((e) => { console.error('ÉCHEC :', e.message); process.exit(1); });
