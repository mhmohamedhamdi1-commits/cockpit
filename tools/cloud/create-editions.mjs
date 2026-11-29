// Crée (ou met à jour) les projets Cloudflare Pages des applications Finance et Finance Pro, branchés sur le même dépôt Git
// que Cockpit, avec les mêmes variables publiques + EDITION. Rejouable.
//   COCKPIT_ENV=dev node tools/cloud/create-editions.mjs   → finance-mh-dev, finance-pro-mh-dev (branche main, base DEV)
//   node tools/cloud/create-editions.mjs                   → finance-mh, finance-pro-mh (branche release, base PROD)
import { loadEnv, need, cf, ENV_NAME } from './lib.mjs';

const env = loadEnv();
need(env, 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID');
const acc = env.CLOUDFLARE_ACCOUNT_ID;
const base = ENV_NAME === 'dev' ? 'cockpit-finances-dev' : 'cockpit-finances';
const suffix = ENV_NAME === 'dev' ? '-dev' : '';
const ref = await cf(env, 'GET', `/accounts/${acc}/pages/projects/${base}`);
const branch = ref.source.config.production_branch;
const vars = Object.fromEntries(Object.entries(ref.deployment_configs.production.env_vars || {}).filter(([, v]) => v && v.type === 'plain_text').map(([k, v]) => [k, { type: 'plain_text', value: v.value }]));
if (!vars.SUPABASE_URL || !vars.SUPABASE_PUBLISHABLE_KEY) throw new Error(`Variables publiques introuvables sur ${base}`);

for (const [name, edition] of [[`finance-mh${suffix}`, 'perso'], [`finance-pro-mh${suffix}`, 'pro'], [`finance-immo-mh${suffix}`, 'immo']]) {
  const env_vars = { ...vars, EDITION: { type: 'plain_text', value: edition } };
  const source = { type: ref.source.type, config: { ...ref.source.config, production_branch: branch, preview_deployment_setting: 'none', deployments_enabled: true, production_deployments_enabled: true } };
  const body = { name, production_branch: branch, source, build_config: { build_command: 'node tools/cloud/pages-build.mjs', destination_dir: 'dist', root_dir: '' }, deployment_configs: { production: { env_vars } } };
  let exists = true;
  try { await cf(env, 'GET', `/accounts/${acc}/pages/projects/${name}`); } catch { exists = false; }
  if (exists) await cf(env, 'PATCH', `/accounts/${acc}/pages/projects/${name}`, body);
  else await cf(env, 'POST', `/accounts/${acc}/pages/projects`, body);
  console.log(`${exists ? 'Mis à jour' : 'Créé'} : ${name} (édition ${edition}, branche ${branch}) → https://${name}.pages.dev`);
  // premier déploiement (build Git de la branche de production)
  const fd = new FormData(); fd.append('branch', branch);
  try { const d = await cf(env, 'POST', `/accounts/${acc}/pages/projects/${name}/deployments`, fd, true); console.log('  déploiement lancé', d.id); }
  catch (e) { console.log('  déploiement : ', e.message.slice(0, 200)); }
}
