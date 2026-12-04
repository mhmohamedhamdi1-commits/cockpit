// Migration 0008 : actualités et marchés en lecture seule (MFA exigée), écriture réservée au service, purge, paramètres par défaut.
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

before(async () => {
  db = new PGlite();
  await db.exec(STUB);
  for (const f of ['0001_schema.sql', '0002_logic.sql', '0004_accounts.sql', '0005_projets.sql', '0006_bourse.sql', '0007_v3.sql', '0008_actus.sql']) await db.exec(mig(f));
  await db.exec(`insert into auth.users values ('${A}')`);
  await db.exec('set role service_role');
  await db.exec(`insert into public.actus (source, categorie, titre, lien, publie) values
    ('Le Monde', 'politique', 'Budget 2027', 'https://ex.fr/a', now() - interval '1 hour'),
    ('Hespress FR', 'maroc', 'Immobilier au Maroc', 'https://ex.fr/b', now() - interval '12 days')`);
  await db.exec(`insert into public.marches (code, label, prix, veille, devise) values ('^FCHI', 'CAC 40', 8156.09, 8044.84, 'EUR')`);
  await db.exec('reset role');
});

test('lecture : tout compte connecté avec MFA voit les actus et les marchés ; sans MFA ou anonyme : rien', async () => {
  await as(A);
  assert.equal((await q('select count(*)::int n from actus'))[0].n, 2);
  assert.equal((await q('select prix from marches'))[0].prix, '8156.09000000');
  await as(A, 'aal1');
  assert.equal((await q('select count(*)::int n from actus'))[0].n, 0, 'sans MFA : invisible');
  assert.equal((await q('select count(*)::int n from marches'))[0].n, 0);
  await as(null);
  await rejects(q('select * from actus'));
});
test('écriture : refusée à tous les utilisateurs (même avec MFA), autorisée au rôle de service ; lien unique ; catégorie contrôlée', async () => {
  await as(A);
  await rejects(q(`insert into actus (source, categorie, titre, lien, publie) values ('X', 'politique', 't', 'https://ex.fr/z', now())`));
  await rejects(q(`update actus set titre = 'piraté'`));
  await rejects(q(`delete from actus`));
  await rejects(q(`insert into marches (code, label, prix) values ('X', 'x', 1)`));
  await db.exec('reset role; set role service_role');
  await rejects(q(`insert into actus (source, categorie, titre, lien, publie) values ('X', 'politique', 't', 'https://ex.fr/a', now())`));   // lien déjà présent
  await rejects(q(`insert into actus (source, categorie, titre, lien, publie) values ('X', 'cuisine', 't', 'https://ex.fr/c', now())`));        // catégorie inconnue
  await q(`insert into actus (source, categorie, titre, lien, publie) values ('X', 'sport', 'Le PSG gagne', 'https://ex.fr/s', now()) on conflict (lien) do nothing`);
  await q(`insert into marches (code, label, prix, veille) values ('^FCHI', 'CAC 40', 8200, 8156) on conflict (code) do update set prix = excluded.prix`);
  assert.equal(Number((await q(`select prix from marches where code = '^FCHI'`))[0].prix), 8200);
});
test('purge : les actualités de plus de 10 jours disparaissent ; réservée au service', async () => {
  await as(A);
  await rejects(q('select ck_purge_actus()'));
  await db.exec('reset role; set role service_role');
  assert.equal((await q('select ck_purge_actus() n'))[0].n, 1);
  await db.exec('reset role');
  assert.equal((await q(`select count(*)::int n from actus where lien = 'https://ex.fr/b'`))[0].n, 0);
});
test('paramètres du briefing : présents pour un nouveau compte, ajoutés aux comptes existants sans écraser les réglages', async () => {
  await db.exec('reset role');
  const B = crypto.randomUUID();
  await db.exec(`insert into auth.users values ('${B}')`);
  const get = async (uid) => Object.fromEntries((await q(`select cle, valeur from params where user_id = '${uid}' and cle like 'actus_%' or user_id = '${uid}' and cle = 'notif_actus'`)).map((r) => [r.cle, r.valeur]));
  const p = await get(B);
  assert.equal(p.notif_actus, 'Oui'); assert.match(p.actus_interets, /ACME.*Maroc.*football/); assert.equal(p.actus_categories.split(',').length, 7);
  // un réglage modifié par l'utilisateur survit à un rejeu de la migration
  await db.exec(`update params set valeur = 'Non' where user_id = '${B}' and cle = 'notif_actus'`);
  await db.exec(mig('0008_actus.sql'));
  assert.equal((await get(B)).notif_actus, 'Non');
  // compte existant sans ces paramètres
  await db.exec(`delete from params where user_id = '${B}' and cle like 'actus_%'`);
  await db.exec(mig('0008_actus.sql'));
  assert.ok((await get(B)).actus_interets);
});
