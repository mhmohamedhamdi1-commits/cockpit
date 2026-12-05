// Codes stables des catégories (migration 0013) : renommer un libellé ne casse rien ; les formules passent par code / rôle.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { defaultRole, catSlug } from '../app/js/roles.js';

const A = '66666666-6666-4666-8666-666666666666';
const B = '77777777-7777-4777-8777-777777777777';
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
const FILES = ['0001_schema.sql', '0002_logic.sql', '0004_accounts.sql', '0005_projets.sql', '0006_bourse.sql', '0007_v3.sql', '0008_actus.sql', '0010_editions.sql', '0011_immo_app.sql', '0012_two_apps.sql', '0013_category_codes.sql', '0016_immo_gestion.sql'];
async function as(uid, aal = 'aal2') {
  await db.exec('reset role');
  await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ sub: uid, aal, role: 'authenticated' })}', false); set role authenticated;`);
}
const q = async (sql, params) => (await db.query(sql, params)).rows;
const ops = (list) => q('select public.apply_ops($1::jsonb, $2) as r', [JSON.stringify(list), 'test']);
async function rejects(p) { try { await p; } catch (e) { return e; } assert.fail('aurait dû échouer'); }
const cat = async (uid, activite, sens, label) => (await q('select * from categories where user_id = $1 and activite = $2 and sens = $3 and categorie = $4 and deleted_at is null', [uid, activite, sens, label]))[0];

before(async () => {
  db = new PGlite();
  await db.exec(STUB);
  for (const f of FILES) await db.exec(mig(f));
  await db.exec(`insert into auth.users values ('${A}'), ('${B}')`);
});

test('chaque catégorie de base a un code unique et un rôle par défaut', async () => {
  await db.exec('reset role');
  const rows = await q('select user_id, code, role, activite, sens, categorie from categories where user_id = $1', [A]);
  assert.ok(rows.length > 60 && rows.every((r) => /^(perso|immo)\.(rev|dep)\./.test(r.code)));
  assert.equal(new Set(rows.map((r) => r.code)).size, rows.length, 'codes uniques');
  const role = (a, s, l) => rows.find((r) => r.activite === a && r.sens === s && r.categorie === l).role;
  assert.equal(role('Perso', 'Dépense', 'La bourse'), 'invest');
  assert.equal(role('Perso', 'Dépense', 'Impôts'), 'impot');
  assert.equal(role('Perso', 'Dépense', 'Impôt sur le revenu'), 'impot');
  assert.equal(role('Perso', 'Dépense', 'Loyer'), 'logement');
  assert.equal(role('Perso', 'Dépense', 'Voyages'), 'exceptionnel');
  assert.equal(role('Perso', 'Revenu', 'Salaire & primes'), 'rev_travail');
  assert.equal(role('Immobilier', 'Revenu', 'Loyer'), 'loyer');
  assert.equal(role('Immobilier', 'Dépense', 'Eau & électricité'), 'eau_elec');
  assert.equal(role('Immobilier', 'Dépense', 'Distribution aux associés'), 'distribution');
  assert.equal(role('Perso', 'Dépense', 'Courses'), null, 'pas de rôle pour une catégorie ordinaire');
  assert.equal((await q('select code from categories where user_id = $1 and activite = $2 and sens = $3 and categorie = $4', [A, 'Immobilier', 'Revenu', 'Loyer']))[0].code, 'immo.rev.loyer');
});

test('une opération saisie par libellé reçoit le code ; saisie par code : le libellé est recopié', async () => {
  await as(A);
  await ops([{ e: 'tx', item: { date: '2026-11-03', activite: 'Perso', sens: 'Dépense', categorie: 'Courses', montant: 10, libelle: 'par libellé' } }]);
  const [t1] = await q(`select categorie, categorie_code from tx where libelle = 'par libellé'`);
  assert.equal(t1.categorie_code, 'perso.dep.courses'); assert.equal(t1.categorie, 'Courses');
  await ops([{ e: 'tx', item: { date: '2026-11-04', activite: 'Perso', sens: 'Dépense', categorie: 'libellé périmé', categorie_code: 'perso.dep.courses', montant: 11, libelle: 'par code' } }]);
  const [t2] = await q(`select categorie, categorie_code from tx where libelle = 'par code'`);
  assert.equal(t2.categorie, 'Courses', 'le libellé suit le code');
  // la nature se déduit de la catégorie (ici Investissement)
  await ops([{ e: 'tx', item: { date: '2026-11-05', activite: 'Perso', sens: 'Dépense', categorie: 'La bourse', montant: 500, libelle: 'bourse' } }]);
  assert.equal((await q(`select nature from tx where libelle = 'bourse'`))[0].nature, 'Investissement');
});

test('renommer une catégorie : une seule ligne modifiée, le libellé suit partout, le code et le rôle restent', async () => {
  await as(A);
  await ops([{ e: 'tx', item: { date: '2026-11-06', activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyer', montant: 1800, devise: 'MAD', libelle: 'loyer nov' } },
    { e: 'recurring', item: { libelle: 'Loyer auto', activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyer', montant: 1800, devise: 'MAD', jour: 5 } }]);
  const loyer = await cat(A, 'Immobilier', 'Revenu', 'Loyer');
  await ops([{ e: 'category', op: 'upsert', item: { id: loyer.id, code: loyer.code, activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyers perçus', groupe: loyer.groupe, nature: loyer.nature, icone: loyer.icone } }]);
  const after = (await q('select code, role, categorie from categories where id = $1', [loyer.id]))[0];
  assert.equal(after.categorie, 'Loyers perçus'); assert.equal(after.code, 'immo.rev.loyer'); assert.equal(after.role, 'loyer');
  assert.equal((await q(`select categorie, categorie_code from tx where libelle = 'loyer nov'`))[0].categorie, 'Loyers perçus');
  assert.equal((await q(`select categorie_code from tx where libelle = 'loyer nov'`))[0].categorie_code, 'immo.rev.loyer');
  assert.equal((await q(`select categorie from recurring where libelle = 'Loyer auto'`))[0].categorie, 'Loyers perçus');
  // saisie d'un ancien appareil avec l'ANCIEN libellé : plus de catégorie de ce nom → la ligne garde son libellé, sans code
  await ops([{ e: 'tx', item: { date: '2026-11-07', activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyer', montant: 1, libelle: 'ancien libellé' } }]);
  assert.equal((await q(`select categorie_code from tx where libelle = 'ancien libellé'`))[0].categorie_code, null);
  // un nom déjà pris est refusé ; renommer vers le nom d'une catégorie supprimée est permis
  await ops([{ e: 'category', op: 'upsert', item: { activite: 'Immobilier', sens: 'Revenu', categorie: 'Test A', groupe: 'Revenus' } }]);
  const a = await cat(A, 'Immobilier', 'Revenu', 'Test A');
  const e = await rejects(ops([{ e: 'category', op: 'upsert', item: { id: a.id, activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyers perçus' } }]));
  assert.match(e.message, /porte déjà ce nom/);
  await ops([{ e: 'category', op: 'delete', item: { id: a.id, code: a.code, activite: 'Immobilier', sens: 'Revenu', categorie: 'Test A' } }]);
  await ops([{ e: 'category', op: 'upsert', item: { activite: 'Immobilier', sens: 'Revenu', categorie: 'Test B', groupe: 'Revenus' } }]);
  const b = await cat(A, 'Immobilier', 'Revenu', 'Test B');
  await ops([{ e: 'category', op: 'upsert', item: { id: b.id, activite: 'Immobilier', sens: 'Revenu', categorie: 'Test A' } }]);
  assert.equal((await q('select categorie from categories where id = $1', [b.id]))[0].categorie, 'Test A');
});

test('rôle modifiable ; nouvelle catégorie : code généré une fois et jamais re-dérivé du libellé', async () => {
  await as(A);
  await ops([{ e: 'category', op: 'upsert', item: { activite: 'Perso', sens: 'Dépense', categorie: 'Crèche', groupe: 'Famille', nature: 'Courant', icone: '👶' } }]);
  const c = await cat(A, 'Perso', 'Dépense', 'Crèche');
  assert.equal(c.code, 'perso.dep.creche'); assert.equal(c.role, null);
  await ops([{ e: 'category', op: 'upsert', item: { id: c.id, activite: 'Perso', sens: 'Dépense', categorie: 'Garde enfant', role: 'logement' } }]);
  const c2 = (await q('select code, role, categorie from categories where id = $1', [c.id]))[0];
  assert.equal(c2.code, 'perso.dep.creche', 'le code ne change pas avec le libellé'); assert.equal(c2.role, 'logement'); assert.equal(c2.categorie, 'Garde enfant');
  // rôle explicitement vidé (chaîne vide) : la catégorie « Loyers perçus » n'est plus « loyer »
  const loyer = (await q(`select id from categories where user_id = $1 and code = 'immo.rev.loyer'`, [A]))[0];
  await ops([{ e: 'category', op: 'upsert', item: { id: loyer.id, activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyers perçus', role: '' } }]);
  assert.equal((await q('select role from categories where id = $1', [loyer.id]))[0].role, '');
  await ops([{ e: 'category', op: 'upsert', item: { id: loyer.id, activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyers perçus', role: 'loyer' } }]);
  // un même libellé peut exister dans deux comptes, chacun avec son code
  await as(B);
  assert.equal((await q(`select code from categories where activite = 'Perso' and sens = 'Dépense' and categorie = 'Courses'`))[0].code, 'perso.dep.courses');
});

test('restauration : un ancien export sans codes reçoit des codes ; un export avec codes retrouve ses catégories renommées', async () => {
  await db.exec('reset role');
  const exp = (await q(`select public.ck_export('${A}') e`))[0].e;
  assert.ok(exp.categories.every((c) => c.code) && exp.tx.every((t) => 'categorie_code' in t), 'l\'export porte les codes');
  // 1) export avec codes mais libellé renommé depuis : la catégorie est retrouvée par son code, pas dupliquée
  const before = (await q(`select count(*)::int n from categories where user_id = '${A}' and deleted_at is null`))[0].n;
  await as(A);
  await q('select public.restore_all($1::jsonb, $2)', [JSON.stringify(exp), 'test']);
  assert.equal((await q(`select count(*)::int n from categories where deleted_at is null`))[0].n, before);
  // 2) ancien export (sans code, sans rôle) : codes et rôles par défaut recréés
  const old = JSON.parse(JSON.stringify(exp));
  for (const c of old.categories) { delete c.code; delete c.role; }
  for (const t of [...old.tx, ...old.recurring]) delete t.categorie_code;
  await q('select public.restore_all($1::jsonb, $2)', [JSON.stringify(old), 'test']);
  const stats = (await q(`select count(*)::int n, count(code)::int avec_code from categories where deleted_at is null`))[0];
  assert.equal(stats.n, stats.avec_code, 'toutes les catégories ont un code');
  assert.equal((await q(`select count(*)::int n from tx where deleted_at is null and categorie_code is null and libelle <> 'ancien libellé'`))[0].n, 0, 'les opérations ont retrouvé leur catégorie par libellé');
});

test('rejeu des migrations : codes et rôles conservés, rien n\'est ré-écrasé', async () => {
  await db.exec('reset role');
  const snap = async () => (await q(`select user_id, code, role, categorie from categories order by user_id, code`)).map((r) => `${r.user_id}|${r.code}|${r.role}|${r.categorie}`).join('\n');
  const s1 = await snap();
  for (const f of FILES) await db.exec(mig(f));
  assert.equal(await snap(), s1);
  assert.equal((await q(`select count(*)::int n from tx where categorie_code is null and deleted_at is null and libelle <> 'ancien libellé'`))[0].n, 0);
});

test('cohérence JS ↔ SQL : rôle par défaut et slug identiques', async () => {
  await db.exec('reset role');
  const cases = [['Perso', 'Dépense', 'La bourse', ''], ['Perso', 'Dépense', 'eCommerce', ''], ['Perso', 'Dépense', 'Impôts', ''], ['Perso', 'Dépense', 'Impôt sur le revenu', ''], ['Perso', 'Dépense', 'Impossible', ''],
    ['Perso', 'Dépense', 'Loyer', 'Logement'], ['Perso', 'Dépense', 'Voyages', 'Voyages'], ['Perso', 'Dépense', 'Téléphone', 'Équipement'], ['Perso', 'Revenu', 'Salaire & primes', 'Revenus'],
    ['Perso', 'Revenu', 'Distribution Résidence Test', 'Revenus'], ['Perso', 'Revenu', 'Football', 'Revenus'], ['Perso', 'Revenu', 'Dividendes', 'Revenus'], ['Perso', 'Dépense', 'Ajustement de trésorerie', 'Autres'],
    ['Immobilier', 'Revenu', 'Loyer', 'Revenus'], ['Immobilier', 'Dépense', 'Loyer', 'Exploitation'], ['Immobilier', 'Dépense', 'Eau & électricité', 'Exploitation'], ['Immobilier', 'Revenu', 'Prêt reçu', 'Financement'],
    ['Immobilier', 'Dépense', 'Remboursement prêt', 'Financement'], ['Immobilier', 'Dépense', 'Distribution aux associés', 'Financement'], ['Immobilier', 'Revenu', 'Apport en capital', 'Financement'],
    ['Immobilier', 'Revenu', 'Caution reçue', 'Financement'], ['Immobilier', 'Dépense', 'Restitution caution', 'Financement'], ['Perso', 'Dépense', 'Courses', 'Alimentation']];
  for (const [a, s, l, g] of cases) {
    const sqlRole = (await q('select public.ck_default_role($1, $2, $3, $4) r', [a, s, l, g]))[0].r || '';
    assert.equal(sqlRole, defaultRole(a, s, l, g), `${a}/${s}/${l}`);
  }
  for (const l of ['Eau & électricité', 'Cœur d\'été', 'Impôts & frais admin', 'Ça va ?', '  Espaces  ']) assert.equal((await q('select public.ck_slug($1) r', [l]))[0].r, catSlug(l), l);
});
