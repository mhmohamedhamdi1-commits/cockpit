// Configure un projet Cloudflare Pages (build Git) : commande de build, branche de production, variables PUBLIQUES (dont EDITION).
// Usage : node tools/cloud/configure-pages.mjs <prod|dev> <perso|immo> <SUPABASE_URL> <SUPABASE_PUBLISHABLE_KEY> <VAPID_PUBLIC_KEY> [BACKUP_URL]
// Le jeton Cloudflare est lu dans .env (jamais en ligne de commande : il resterait dans l'historique du shell).
// Supprime les variables inconnues du projet (sauf EDITION, toujours réécrite) et désactive les déploiements de prévisualisation.
import { loadEnv } from './lib.mjs';
const [, , target, edition, url, key, vapid, backup] = process.argv;
const env0 = loadEnv();
const T = env0.CLOUDFLARE_API_TOKEN, AID = env0.CLOUDFLARE_ACCOUNT_ID;
const branch = { prod: 'release', dev: 'main' }[target];
const name = { perso: 'finance-mh', immo: 'finance-immo-mh' }[edition] + (target === 'dev' ? '-dev' : '');
if (!T || !AID || !branch || !edition || !/^(finance-mh|finance-immo-mh)/.test(name) || !url || !/^sb_publishable_/.test(key || '') || !vapid) { console.error('Usage : voir l\'en-tête du fichier (clé obligatoirement sb_publishable_…)'); process.exit(1); }
const call = async (method, path, body) => (await fetch('https://api.cloudflare.com/client/v4' + path, { method, headers: { Authorization: 'Bearer ' + T, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json();

const cur = (await call('GET', `/accounts/${AID}/pages/projects/${name}`)).result;
if (!cur) { console.error('Projet introuvable', name); process.exit(1); }
const env = { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key, VAPID_PUBLIC_KEY: vapid, NODE_VERSION: '20', EDITION: edition, ...(backup ? { BACKUP_URL: backup } : {}) };
const vars = Object.fromEntries(Object.entries(env).map(([k, v]) => [k, { type: 'plain_text', value: v }]));
for (const old of Object.keys(cur.deployment_configs.production.env_vars || {})) if (!(old in env)) vars[old] = null;
cur.source.config.production_branch = branch;
cur.source.config.preview_deployment_setting = 'none';
const r = await call('PATCH', `/accounts/${AID}/pages/projects/${name}`, {
  production_branch: branch, source: cur.source,
  build_config: { build_command: 'node tools/cloud/pages-build.mjs', destination_dir: 'dist', root_dir: '' },
  deployment_configs: { production: { env_vars: vars } },
});
console.log(name, r.success ? 'OK' : 'ÉCHEC', (r.errors || []).map((e) => e.message).join('; '));
if (r.success) console.log('branche :', r.result.source.config.production_branch, '| build :', r.result.build_config.build_command, '->', r.result.build_config.destination_dir, '| variables :', Object.keys(r.result.deployment_configs.production.env_vars).join(', '));
