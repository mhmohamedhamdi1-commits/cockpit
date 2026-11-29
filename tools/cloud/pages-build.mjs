// Build du site pour Cloudflare Pages (build Git) : app/ -> dist/ avec la configuration publique de l'environnement.
// Aucune dépendance. Variables lues (réglées dans Cloudflare Pages > Settings > Variables, toutes publiques) :
//   SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, VAPID_PUBLIC_KEY, BACKUP_URL (optionnelle), SIGNUP_LOCKED=1 (optionnelle),
//   EDITION = full (Cockpit, par défaut) | perso (Finance) | pro (Finance Pro) : même code, application publiée différente
// La clé « publishable » est faite pour être visible ; ne JAMAIS mettre ici une clé secrète / service_role / jeton API.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const SRC = path.join(ROOT, 'app'), DIST = process.env.DIST_DIR ? path.resolve(process.env.DIST_DIR) : path.join(ROOT, 'dist');   // DIST_DIR : tests d'interface en parallèle
const e = process.env;

const fail = (m) => { console.error('ERREUR build : ' + m); process.exit(1); };
const url = (e.SUPABASE_URL || '').trim().replace(/\/$/, '');
const key = (e.SUPABASE_PUBLISHABLE_KEY || '').trim();
const vapid = (e.VAPID_PUBLIC_KEY || '').trim();
const backupUrl = (e.BACKUP_URL || '').trim().replace(/\/$/, '');
const edition = ['perso', 'pro', 'immo'].includes((e.EDITION || '').trim()) ? e.EDITION.trim() : 'full';

if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) fail('SUPABASE_URL absente ou invalide');
if (!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key)) fail('SUPABASE_PUBLISHABLE_KEY absente ou invalide (doit commencer par sb_publishable_)');
if (!vapid) fail('VAPID_PUBLIC_KEY absente');

function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p, base) : [path.relative(base, p).split(path.sep).join('/')];
  });
}

fs.rmSync(DIST, { recursive: true, force: true });
fs.cpSync(SRC, DIST, { recursive: true });
const buildId = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

fs.writeFileSync(path.join(DIST, 'config.js'), `// Généré le ${new Date().toISOString()} par tools/cloud/pages-build.mjs — configuration publique (aucun secret)
export const CONFIG = ${JSON.stringify({ url, key, vapid, backupUrl: backupUrl || '__BACKUP_URL__', allowSignup: e.SIGNUP_LOCKED !== '1', build: buildId, edition }, null, 2)};
`);

// ---------- identité de l'application publiée (nom, icônes, raccourcis) ----------
if (edition !== 'full') {
  const ID = {
    perso: { name: 'Finance', long: 'Finance — revenus, dépenses, patrimoine', desc: 'Suivi perso : revenus, dépenses, résultat, cashflow et patrimoine', shortcuts: [{ name: 'Nouvelle opération', url: '/#/ops?new=1' }, { name: 'Patrimoine', url: '/#/wealth' }] },
    pro: { name: 'Finance Pro', long: 'Finance Pro — entreprise, bourse, conseils', desc: 'Projets : entreprise, bourse, conseils, impôt et recommandations', shortcuts: [{ name: 'Entreprise', url: '/#/entreprise' }, { name: 'Bourse', url: '/#/bourse' }, { name: 'Conseils', url: '/#/reco' }] },
    immo: { name: 'Finance Immo', long: 'Finance Immo — mes biens immobiliers', desc: 'Immobilier : projets, loyers, locataires, associés et reporting', shortcuts: [{ name: 'Encaisser les loyers', url: '/#/immo' }, { name: 'Reporting', url: '/#/report' }, { name: 'Nouvelle opération', url: '/#/ops?new=1' }] },
  }[edition];
  const icon = (n) => `/icons/${edition}-${n}-noir.png`;
  const mf = JSON.parse(fs.readFileSync(path.join(DIST, 'manifest.webmanifest'), 'utf8'));
  Object.assign(mf, { id: `/?app=${edition}`, name: ID.long, short_name: ID.name, description: ID.desc,
    icons: [{ src: icon('192'), sizes: '192x192', type: 'image/png' }, { src: icon('512'), sizes: '512x512', type: 'image/png' }, { src: icon('maskable-512'), sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
    shortcuts: ID.shortcuts.map((x) => ({ ...x, icons: [{ src: icon('192'), sizes: '192x192' }] })) });
  fs.writeFileSync(path.join(DIST, 'manifest.webmanifest'), JSON.stringify(mf, null, 2));
  let html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${ID.name}</title>`).replace(/(name="apple-mobile-web-app-title" content=")[^"]*/, `$1${ID.name}`)
    .replace(/(name="description" content=")[^"]*/, `$1${ID.desc}`).replace('/icons/icon-noir.svg', `/icons/${edition}-noir.svg`).replace('/icons/apple-touch-icon-noir.png', icon('apple-touch'));
  fs.writeFileSync(path.join(DIST, 'index.html'), html);
  const sw = path.join(DIST, 'sw.js');
  fs.writeFileSync(sw, fs.readFileSync(sw, 'utf8').replace(/'Cockpit'/g, `'${ID.name}'`).replace(/\/icons\/icon-192-noir\.png/g, icon('192')));
}

// pdf.js (import de relevés PDF, ~1,7 Mo) n'est chargé qu'à la demande : pas dans le pré-cache hors ligne
const assets = ['/', ...walk(DIST).filter((f) => !['sw.js', '_headers'].includes(f) && !f.endsWith('.map') && !f.startsWith('vendor/pdf')).map((f) => '/' + f)];
const swPath = path.join(DIST, 'sw.js');
fs.writeFileSync(swPath, fs.readFileSync(swPath, 'utf8').replace('__BUILD__', buildId).replace('__ASSETS__', JSON.stringify(assets)));

const connect = ["'self'", url, url.replace('https', 'wss'), backupUrl].filter(Boolean).join(' ');
fs.writeFileSync(path.join(DIST, '_headers'), `/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src ${connect}; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  X-Frame-Options: DENY
/sw.js
  Cache-Control: no-cache
/index.html
  Cache-Control: no-cache
/config.js
  Cache-Control: no-cache
`);

// garde-fous : aucun placeholder ne doit survivre dans ce qui est publié
for (const f of ['config.js', 'sw.js']) {
  const t = fs.readFileSync(path.join(DIST, f), 'utf8');
  const left = (t.match(/__[A-Z_]+__/g) || []).filter((x) => x !== '__BACKUP_URL__');
  if (left.length) fail(`${f} contient encore des placeholders : ${[...new Set(left)].join(', ')}`);
}
console.log(`Site construit dans dist/ — ${{ full: 'Cockpit', perso: 'Finance', pro: 'Finance Pro', immo: 'Finance Immo' }[edition]}, build ${buildId}, ${assets.length} fichiers, projet ${url.slice(8, 28)}…, inscriptions ${e.SIGNUP_LOCKED === '1' ? 'fermées' : 'ouvertes'}`);
