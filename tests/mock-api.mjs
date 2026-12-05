// Fausse API Supabase pour les tests d'interface (navigateur headless) : lecture des tables, apply_ops en mémoire,
// auth MFA simulée, fonctions de bourse. AUCUNE base réelle n'est touchée.
//   import { installMockApi, makeSession, buildDist, serveDist } from './mock-api.mjs'
import { vigieFunction } from './vigie-mock.mjs';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { BY_ENTITY, TABLES } from '../app/js/schema.js';
import { UID, MOCK_QUOTES } from './mockdata.mjs';
import { baseCode, defaultRole } from '../app/js/roles.js';

export const FAKE_URL = 'https://abcdefghijklmnopqrst.supabase.co';
const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

// Construit dist/ avec une configuration factice (le navigateur ne contactera jamais ce domaine : tout est intercepté)
export function buildDist(dir = path.join(ROOT, 'dist'), edition = 'perso') {
  execFileSync('node', [path.join(ROOT, 'tools/cloud/pages-build.mjs')], { cwd: ROOT, stdio: 'pipe', env: { ...process.env, EDITION: edition, DIST_DIR: dir, SUPABASE_URL: FAKE_URL, SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_mockmockmockmockmockmock', VAPID_PUBLIC_KEY: 'BMockMockMockMockMockMock' } });
}
export function serveDist(port = 8788, dir = path.join(ROOT, 'dist')) {
  const DIST = path.resolve(dir);
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.wasm': 'application/wasm' };
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p === '/') p = '/index.html';
    const f = path.join(DIST, path.normalize(p));
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok({ url: `http://localhost:${port}`, close: () => srv.close() })));
}

export function makeSession() {
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, aal: 'aal2', role: 'authenticated', email: 'test@cockpit.test', exp: Math.floor(Date.now() / 1000) + 36000, amr: [{ method: 'totp' }] })}.sig`;
  return { access_token: jwt, refresh_token: 'r', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, token_type: 'bearer',
    user: { id: UID, email: 'test@cockpit.test', aud: 'authenticated', factors: [{ id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'Test', created_at: new Date().toISOString() }], app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } };
}

const round2 = (v) => Math.round(v * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');
let newSeq = 100000;

// Règles serveur minimales (suffisantes pour exercer l'interface)
function normalize(db, table, r, fx) {
  if (table === 'tx') {
    r.devise = ['EUR', 'MAD', 'USD', 'GBP', 'CHF'].includes(r.devise) ? r.devise : 'EUR';
    const rate = r.devise === 'EUR' ? 1 : (r.taux > 0 && r.taux !== 1 ? r.taux : fx[r.devise] || 1);
    r.taux = rate; r.montant = round2(Number(r.montant)); r.montant_eur = round2(r.montant * rate);
    r.periode = r.periode || r.date.slice(0, 7);
    // comme le serveur : la catégorie se retrouve par code (le libellé est alors recopié) ou, à défaut, par libellé (le code est alors renseigné)
    const cat = db.categories.find((c) => !c.deleted_at && c.activite === r.activite && c.sens === r.sens && (r.categorie_code ? c.code === r.categorie_code : c.categorie === r.categorie));
    if (cat) { r.categorie_code = cat.code; r.categorie = cat.categorie; } else r.categorie_code = null;
    if (!r.nature) r.nature = (cat || {}).nature || 'Courant';
    for (const k of ['detail', 'libelle', 'tiers', 'lot', 'ref', 'note']) r[k] = r[k] ?? '';
  } else if (table === 'lots' && !String(r.code || '').trim()) {
    const used = db.lots.filter((l) => !l.deleted_at && (l.projet_id || null) === (r.projet_id || null) && /^\d+$/.test(l.code)).map((l) => +l.code);
    r.code = pad(Math.max(-1, ...used) + 1);
  } else if (table === 'snapshots') {
    r.solde_eur = round2(r.solde * (r.devise === 'EUR' ? 1 : fx[r.devise] || 1));
  }
}

export async function installMockApi(ctx, db, { onRpc } = {}) {
  const fx = { MAD: 0.0913, USD: 0.92, GBP: 1.15, CHF: 1.06 };
  const log = [];
  await ctx.route(`${FAKE_URL}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
    const json = (b, s = 200, extra = {}) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b), headers: { ...cors, 'content-range': '0-*/*', ...extra } });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    const session = makeSession();
    if (u.pathname.startsWith('/auth/v1/user')) return json(session.user);
    if (u.pathname.startsWith('/auth/v1/')) return json({});
    if (u.pathname === '/functions/v1/bourse') {
      const body = JSON.parse(req.postData() || '{}');
      if (body.action === 'quotes') return json({ quotes: MOCK_QUOTES.filter((q) => (body.symbols || []).includes(q.symbole)) });
      if (body.action === 'search') return json({ results: [{ symbole: 'CW8.PA', nom: 'Amundi MSCI World', place: 'Paris', type: 'ETF', secteur: '' }, { symbole: 'MSFT', nom: 'Microsoft Corporation', place: 'NASDAQ', type: 'Action', secteur: 'Technologie' }] });
      return json({ ok: true });
    }
    if (u.pathname === '/functions/v1/vigie') {
      const r = vigieFunction(JSON.parse(req.postData() || '{}'), db);
      const { __status, ...rest } = r; return json(rest, __status || 200);
    }
    if (u.pathname.startsWith('/functions/')) return json({ ok: true, sent: 0 });
    if (u.pathname.startsWith('/rest/v1/rpc/')) {
      const name = u.pathname.split('/').pop();
      const body = JSON.parse(req.postData() || '{}');
      log.push({ rpc: name, body });
      if (onRpc) { const r = await onRpc(name, body, db); if (r !== undefined) return json(r); }
      if (name === 'apply_ops') {
        const now = new Date().toISOString();
        for (const o of body.p_ops) {
          if (o.e === 'action') continue;
          if (o.e === 'param') { const cur = db.params.find((p) => p.cle === o.item.cle); if (cur) Object.assign(cur, { valeur: o.item.valeur, updated_at: now, version: cur.version + 1 }); else db.params.push({ id: crypto.randomUUID(), user_id: UID, seq: newSeq++, version: 1, created_at: now, updated_at: now, deleted_at: null, ...o.item }); continue; }
          if (o.e === 'category') {
            const it = o.item;
            let cat = db.categories.find((c) => (it.id && c.id === it.id) || (it.code && c.code === it.code) || (c.activite === it.activite && c.sens === it.sens && c.categorie === it.categorie));
            if (o.op === 'delete') { if (cat) { cat.deleted_at = now; cat.version++; } continue; }
            if (!cat) {
              cat = { id: crypto.randomUUID(), user_id: UID, seq: newSeq++, legacy_id: null, version: 0, created_at: now, deleted_at: null, groupe: 'Autres', nature: 'Courant', icone: '•', activite: it.activite, sens: it.sens, categorie: String(it.categorie).trim(),
                code: it.code || baseCode(it.activite, it.sens, it.categorie), role: 'role' in it ? it.role : defaultRole(it.activite, it.sens, it.categorie, it.groupe) };
              db.categories.push(cat);
            }
            const old = cat.categorie;
            if (it.categorie) cat.categorie = String(it.categorie).trim();
            for (const k of ['groupe', 'nature', 'icone']) if (it[k]) cat[k] = it[k];
            if ('role' in it) cat.role = it.role ?? '';
            cat.deleted_at = null; cat.updated_at = now; cat.version++;
            if (old !== cat.categorie) for (const k of ['tx', 'recurring', 'import_lignes']) for (const r of db[k] || []) if (r.categorie_code === cat.code) { r.categorie = cat.categorie; r.updated_at = now; r.version = (r.version || 0) + 1; }
            continue;
          }
          const def = BY_ENTITY[o.e]; if (!def) continue;
          const table = (db[def.key] ||= []);
          if (o.op === 'delete') { const r = table.find((x) => x.id === o.id); if (r) { r.deleted_at = now; r.updated_at = now; r.version++; } continue; }
          const item = { ...o.item }; const ins = item._insert; delete item._insert;
          let cur = item.id && table.find((x) => x.id === item.id);
          if (cur && ins) continue;
          if (!cur) { cur = { id: item.id || crypto.randomUUID(), user_id: UID, seq: newSeq++, legacy_id: null, version: 0, created_at: now, deleted_at: null }; table.push(cur); }
          delete item.version;
          Object.assign(cur, item); normalize(db, def.key, cur, fx);
          if (def.key === 'documents' && !cur.numero) { const pre = { avis: 'AV', recu: 'RE', quittance: 'QU', facture: 'FA', relance: 'RL', revision: 'RV' }[cur.kind] || 'RG'; cur.numero = `${pre}-2026-${String(table.filter((x) => (x.numero || '').startsWith(pre)).length + 1).padStart(4, '0')}`; }   // numérotation serveur simulée
          cur.updated_at = now; cur.version = (cur.version || 0) + 1;
        }
        return json({ ok: true, ids: [] });
      }
      return json({ ok: true });
    }
    const table = u.pathname.replace('/rest/v1/', '');
    if (table === 'fx_rates') return json([{ pair: 'MAD/EUR', rate: fx.MAD, date: new Date().toISOString().slice(0, 10), source: 'test' }, { pair: 'USD/EUR', rate: fx.USD, date: new Date().toISOString().slice(0, 10), source: 'test' }, { pair: 'GBP/EUR', rate: fx.GBP, date: new Date().toISOString().slice(0, 10), source: 'test' }, { pair: 'CHF/EUR', rate: fx.CHF, date: new Date().toISOString().slice(0, 10), source: 'test' }]);
    if (['projet_membres', 'cours_hist', 'restore_points', 'change_log', 'push_subscriptions'].includes(table)) return json([]);
    if (table === 'cours') return json(MOCK_QUOTES.map((q) => ({ ...q, maj: new Date().toISOString() })));
    const rows = db[table];
    if (!rows) return json([]);
    const off = Number(u.searchParams.get('offset') || 0);
    const range = req.headers()['range'];
    if (off > 0 || (range && !range.startsWith('0-'))) return json([]);
    let out = rows;
    for (const [k, v] of u.searchParams) {
      if (k === 'updated_at' && v.startsWith('gt.')) out = out.filter((r) => r.updated_at > v.slice(3));
      else if (k === 'deleted_at' && v === 'is.null') out = out.filter((r) => !r.deleted_at);
      else if (['id', 'projet_id', 'symbole', 'symbol', 'compte', 'pair'].includes(k) && v.startsWith('eq.')) out = out.filter((r) => String(r[k]) === v.slice(3));
    }
    return json(out);
  });
  return { log, fx };
}

export const sessionInit = (s, prefs = {}) => { localStorage.setItem('cockpit-auth', JSON.stringify(s)); localStorage.setItem('cockpit.prefs.v1', JSON.stringify({ uiMode: 'complet', uiV: 2, ...prefs })); };

// Playwright ne transmet qu'UN argument à un script d'initialisation : session + préférences sont donc passées dans un seul objet.
// (addInitScript(sessionInit, session, prefs) ignorait `prefs` : langue, devise, thème n'étaient jamais appliqués.)
// affichage « complet » par défaut dans les tests fonctionnels existants (ils vérifient toutes les cartes) ; tests/simple-ui.mjs teste l'affichage simple
export const initSession = (ctx, session, prefs = {}) => ctx.addInitScript(({ s, p }) => { localStorage.setItem('cockpit-auth', JSON.stringify(s)); if (!localStorage.getItem('cockpit.prefs.v1')) localStorage.setItem('cockpit.prefs.v1', JSON.stringify(p)); }, { s: session, p: { uiMode: 'complet', uiV: 2, ...prefs } });   // préférences posées seulement au 1er chargement : elles survivent aux rechargements
