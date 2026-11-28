// Migration 0009 : cache des recommandations (service seul) et configuration de l'assistant IA (clé illisible depuis l'application).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const A = '55555555-5555-4555-8555-555555555555';
let db;
const mig = (f) => readFileSync(new URL(`../supabase/migrations/${f}`, import.meta.url), 'utf8');
const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated;
`;
async function as(uid, aal = 'aal2') {
  await db.exec('reset role');
  if (!uid) { await db.exec(`select set_config('request.jwt.claims', '', false); set role anon;`); return; }
  await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ sub: uid, aal, role: 'authenticated' })}', false); set role authenticated;`);
}
const q = async (sql, params) => (await db.query(sql, params)).rows;
async function rejects(p) { try { await p; } catch (e) { return e; } assert.fail('aurait dû échouer'); }

const B = '66666666-6666-4666-8666-666666666666';
before(async () => {
  db = new PGlite();
  await db.exec(STUB);
  for (const f of ['0001_schema.sql', '0002_logic.sql', '0004_accounts.sql', '0005_projets.sql', '0006_bourse.sql', '0007_v3.sql', '0008_actus.sql', '0009_reco.sql', '0009_reco.sql']) await db.exec(mig(f));   // rejouable
  await db.exec(`insert into auth.users values ('${A}'), ('${B}')`);
  await db.exec('set role service_role');
  await db.exec(`insert into public.reco_cache (cle, data) values ('ipos', '{"recentes": []}')`);
  await db.exec(`insert into public.ia_config (user_id, fournisseur, cle) values ('${A}', 'gemini', 'AIzaSECRET-0123456789012345'), ('${B}', 'groq', 'gsk_SECRET-0123456789012345')`);
  await db.exec('reset role');
});

test('reco_cache : aucun accès depuis l’application (ni anonyme, ni connecté) ; le service lit et écrit', async () => {
  await as(A); await rejects(q('select * from public.reco_cache'));
  await rejects(q(`insert into public.reco_cache (cle, data) values ('x', '{}')`));
  await as(null); await rejects(q('select * from public.reco_cache'));
  await db.exec('reset role; set role service_role');
  assert.equal((await q('select count(*)::int n from public.reco_cache'))[0].n, 1);
  await db.exec('reset role');
});

test('ia_config : je vois mon fournisseur et si une clé existe, jamais la clé ; rien des autres ; pas d’écriture directe', async () => {
  await as(A);
  const rows = await q('select user_id, fournisseur, a_cle from public.ia_config');
  assert.deepEqual(rows.map((r) => [r.user_id, r.fournisseur, r.a_cle]), [[A, 'gemini', true]]);
  await rejects(q('select cle from public.ia_config'));
  await rejects(q('select * from public.ia_config'));
  await rejects(q(`update public.ia_config set cle = 'x'`));
  await rejects(q(`insert into public.ia_config (user_id, cle) values ('${A}', 'x')`));
  await as(A, 'aal1'); assert.equal((await q('select user_id from public.ia_config')).length, 0, 'MFA exigée');
  await as(A); await q('delete from public.ia_config');
  await db.exec('reset role; set role service_role');
  assert.deepEqual((await q('select user_id from public.ia_config')).map((r) => r.user_id), [B], 'je ne supprime que ma configuration');
  await rejects(db.query(`insert into public.ia_config (user_id, fournisseur, cle) values ('${A}', 'autre', 'x')`));
  await db.exec('reset role');
});
