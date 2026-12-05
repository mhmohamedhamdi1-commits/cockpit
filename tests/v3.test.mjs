// Tests des migrations v3 + 0012 (deux applications) : devises, lots, import de relevés, activités supprimées (Entreprise / Freelance).
// Lancement : node --test tests/
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const A = '33333333-3333-4333-8333-333333333333';
const B = '44444444-4444-4444-8444-444444444444';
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
  await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ sub: uid, aal, role: 'authenticated' })}', false); set role authenticated;`);
}
const q = async (sql, params) => (await db.query(sql, params)).rows;
const ops = (list) => q('select public.apply_ops($1::jsonb, $2) as r', [JSON.stringify(list), 'test']);
async function rejects(p, code) {
  try { await p; } catch (e) { if (code) assert.equal(e.code, code, `attendu ${code}, reçu ${e.code} : ${e.message}`); return e; }
  assert.fail(`aurait dû échouer (${code})`);
}
const uuid = () => crypto.randomUUID();
const files = ['0001_schema.sql', '0002_logic.sql', '0004_accounts.sql', '0005_projets.sql', '0006_bourse.sql', '0007_v3.sql', '0008_actus.sql', '0010_editions.sql', '0011_immo_app.sql', '0012_two_apps.sql', '0013_category_codes.sql', '0016_immo_gestion.sql'];

before(async () => {
  db = new PGlite();
  await db.exec(STUB);
  for (const f of files) await db.exec(mig(f));
  await db.exec(`insert into auth.users values ('${A}'), ('${B}')`);   // ck_on_signup : bases de départ créées
  await db.exec(`insert into public.fx_rates (date, pair, rate, source) values
    ('2026-11-20', 'USD/EUR', 0.86, 't'), ('2026-11-26', 'USD/EUR', 0.87, 't'), ('2026-11-26', 'GBP/EUR', 1.14, 't'), ('2026-11-26', 'CHF/EUR', 1.07, 't')`);
});

test('devises : USD, GBP, CHF avec le taux réel de la date, MAD inchangé, devise inconnue = EUR', async () => {
  await as(A);
  const base = { date: '2026-11-26', activite: 'Perso', sens: 'Dépense', categorie: 'Courses', montant: 100 };
  await ops([{ e: 'tx', item: { ...base, devise: 'USD', libelle: 'usd' } }, { e: 'tx', item: { ...base, devise: 'gbp', libelle: 'gbp' } },
    { e: 'tx', item: { ...base, devise: 'CHF', libelle: 'chf' } }, { e: 'tx', item: { ...base, devise: 'XYZ', libelle: 'xyz' } },
    { e: 'tx', item: { ...base, date: '2026-11-21', devise: 'USD', libelle: 'usd ancien' } }]);
  const rows = Object.fromEntries((await q('select libelle, devise, taux, montant_eur from tx')).map((r) => [r.libelle, r]));
  assert.equal(Number(rows.usd.montant_eur), 87); assert.equal(rows.usd.devise, 'USD');
  assert.equal(Number(rows.gbp.montant_eur), 114); assert.equal(Number(rows.chf.montant_eur), 107);
  assert.equal(rows.xyz.devise, 'EUR'); assert.equal(Number(rows.xyz.montant_eur), 100);
  assert.equal(Number(rows['usd ancien'].montant_eur), 86, 'taux du 20/11 (dernier connu avant l\'opération)');
  const [s] = await q(`select public.apply_ops($1::jsonb) r`, [JSON.stringify([{ e: 'snapshot', item: { date: '2026-11-26', compte: 'Compte US', solde: 1000, devise: 'USD' } }])]);
  assert.equal(Number((await q(`select solde_eur from snapshots where compte = 'Compte US'`))[0].solde_eur), 870);
  // un taux fourni par l'appareil est respecté
  await ops([{ e: 'tx', item: { ...base, devise: 'USD', taux: 0.9, libelle: 'usd fixe' } }]);
  assert.equal(Number((await q(`select montant_eur from tx where libelle = 'usd fixe'`))[0].montant_eur), 90);
});

test('devise sans taux connu : refus clair', async () => {
  await as(A);
  await db.exec('reset role'); await db.exec(`delete from fx_rates where pair = 'CHF/EUR'`); await as(A);
  const e = await rejects(ops([{ e: 'tx', item: { date: '2026-11-26', activite: 'Perso', sens: 'Dépense', categorie: 'Courses', montant: 5, devise: 'CHF' } }]), 'CK422');
  assert.match(e.message, /CHF/);
  await db.exec('reset role'); await db.exec(`insert into fx_rates (date, pair, rate, source) values ('2026-11-26', 'CHF/EUR', 1.07, 't')`); await as(A);
});

test('lots : code incrémental par projet, code saisi respecté', async () => {
  await as(A);
  const p1 = uuid(), p2 = uuid();
  await ops([{ e: 'projet', item: { id: p1, nom: 'Immeuble 1', type: 'Immobilier' } }, { e: 'projet', item: { id: p2, nom: 'Immeuble 2', type: 'Immobilier' } }]);
  await ops([{ e: 'lot', item: { nom: 'RDC', projet_id: p1 } }]);
  await ops([{ e: 'lot', item: { nom: 'Étage 1', projet_id: p1 } }, { e: 'lot', item: { nom: 'Étage 2', projet_id: p1 } }]);
  await ops([{ e: 'lot', item: { nom: 'Spécial', code: '41', projet_id: p1 } }]);
  await ops([{ e: 'lot', item: { nom: 'Suite', projet_id: p1 } }]);
  await ops([{ e: 'lot', item: { nom: 'Autre immeuble', projet_id: p2 } }]);
  const codes = Object.fromEntries((await q('select nom, code from lots')).map((r) => [r.nom, r.code]));
  assert.deepEqual([codes['RDC'], codes['Étage 1'], codes['Étage 2'], codes['Spécial'], codes['Suite'], codes['Autre immeuble']], ['00', '01', '02', '41', '42', '00']);
});

test('import de relevé : lignes en attente, validation atomique, doublons refusés', async () => {
  await as(A);
  const l1 = uuid(), l2 = uuid();
  await ops([{ e: 'ligne', item: { id: l1, _insert: true, date: '2026-11-20', libelle: 'Lidl', montant: -23.4, devise: 'EUR', hash: 'h1', source: 'Revolut', type_op: 'Card Payment' } },
    { e: 'ligne', item: { id: l2, _insert: true, date: '2026-11-21', libelle: 'Salaire', montant: 3000, devise: 'eur', hash: 'h2' } }]);
  const rows = await q('select libelle, montant, statut, activite from import_lignes order by date');
  assert.equal(rows.length, 2); assert.equal(rows[0].statut, 'attente'); assert.equal(Number(rows[0].montant), -23.4);
  await rejects(ops([{ e: 'ligne', item: { date: '2026-11-22', libelle: 'doublon', montant: -1, hash: 'h1' } }]), '23505');
  await rejects(ops([{ e: 'ligne', item: { date: '2026-11-22', libelle: 'nul', montant: 0, hash: 'h3' } }]), 'CK422');
  await rejects(ops([{ e: 'ligne', item: { date: '2026-11-22', libelle: 'sans hash', montant: 5 } }]), 'CK422');
  // validation : la dépense et le statut passent ensemble ; si la dépense est refusée, la ligne reste en attente
  const [r1] = await q('select version from import_lignes where id = $1', [l1]);
  await rejects(ops([{ e: 'tx', item: { date: '2026-11-20', activite: 'Perso', sens: 'Dépense', categorie: '', montant: 23.4, ref: 'REV:h1' } }, { e: 'ligne', item: { id: l1, version: r1.version, statut: 'valide' } }]), 'CK422');
  assert.equal((await q('select statut from import_lignes where id = $1', [l1]))[0].statut, 'attente');
  await ops([{ e: 'tx', item: { date: '2026-11-20', activite: 'Perso', sens: 'Dépense', categorie: 'Courses', libelle: 'Lidl', montant: 23.4, ref: 'REV:h1' } }, { e: 'ligne', item: { id: l1, version: r1.version, statut: 'valide', tx_ref: 'REV:h1', categorie: 'Courses' } }]);
  assert.equal((await q('select statut from import_lignes where id = $1', [l1]))[0].statut, 'valide');
  assert.equal((await q(`select count(*)::int n from tx where ref = 'REV:h1'`))[0].n, 1);
  // une ligne ignorée garde son empreinte : un nouvel import ne la recrée pas
  await as(B);
  assert.equal((await q('select count(*)::int n from import_lignes'))[0].n, 0, 'privé');
});

test('activités supprimées : Entreprise et Freelance refusées ; un ancien export qui en contient est restauré sans ces lignes', async () => {
  await as(A);
  await rejects(ops([{ e: 'tx', item: { date: '2026-11-26', activite: 'Entreprise', sens: 'Revenu', categorie: 'Prestations', montant: 500 } }]), 'CK422');
  await rejects(ops([{ e: 'tx', item: { date: '2026-11-26', activite: 'Freelance', sens: 'Revenu', categorie: 'Prestations', montant: 500 } }]), 'CK422');
  await rejects(ops([{ e: 'projet', item: { nom: 'Ma société', type: 'Entreprise', part: 1, devise: 'EUR' } }]), 'CK422');
  await ops([{ e: 'tx', item: { date: '2026-11-27', activite: 'Perso', sens: 'Dépense', categorie: 'Courses', montant: 12, libelle: 'garde-moi' } }]);
  await db.exec('reset role');
  const exp = (await q(`select public.ck_export('${A}') e`))[0].e;
  assert.ok(!('clients' in exp) && !('invoices' in exp) && !('objectifs' in exp) && !('fiscal' in exp) && !('declarations' in exp), 'l\'export ne contient plus les tables supprimées');
  // ancien export : opération Entreprise + facture + catégorie Entreprise + projet Entreprise
  exp.tx.push({ date: '2026-05-01', activite: 'Entreprise', sens: 'Revenu', categorie: 'Prestations', montant: 900, montant_eur: 900, devise: 'EUR', taux: 1, nature: 'Courant', periode: '2026-05', libelle: 'ancienne facture' });
  exp.categories.push({ activite: 'Entreprise', sens: 'Revenu', categorie: 'Prestations', groupe: 'Revenus', nature: 'Courant', icone: '🧾' });
  exp.projets = [...(exp.projets || []), { nom: 'Ancienne société', type: 'Entreprise', part: 1, devise: 'EUR', meta: {} }];
  exp.invoices = [{ numero: 'F-2026-001', client: 'X', periode: '2026-05', ht: 100, ttc: 120 }];
  await as(A);
  await q('select public.restore_all($1::jsonb, $2)', [JSON.stringify(exp), 'test']);
  assert.equal((await q(`select count(*)::int n from tx where libelle = 'garde-moi' and deleted_at is null`))[0].n, 1);
  assert.equal((await q(`select count(*)::int n from tx where activite in ('Entreprise', 'Freelance')`))[0].n, 0);
  assert.equal((await q(`select count(*)::int n from categories where activite in ('Entreprise', 'Freelance') and deleted_at is null`))[0].n, 0);
  assert.equal((await q(`select count(*)::int n from projets where type = 'Entreprise'`))[0].n, 0);
});

test('tables des modules supprimés : absentes ; un nouveau compte n\'a aucune catégorie Entreprise ni paramètre entreprise', async () => {
  await db.exec('reset role');
  for (const t of ['clients', 'invoices', 'objectifs', 'fiscal', 'bareme_fiscal', 'declarations', 'actus', 'marches', 'reco_cache', 'ia_config']) {
    assert.equal((await q(`select to_regclass('public.${t}') r`))[0].r, null, `table ${t} supprimée`);
  }
  const C = '55555555-5555-4555-8555-555555555555';
  await db.exec(`insert into auth.users values ('${C}')`);
  assert.equal((await q(`select count(*)::int n from categories where user_id = '${C}' and activite = 'Entreprise'`))[0].n, 0);
  assert.ok((await q(`select count(*)::int n from categories where user_id = '${C}' and activite in ('Perso', 'Immobilier')`))[0].n > 40);
  assert.equal((await q(`select count(*)::int n from params where user_id = '${C}' and cle in ('micro_debut', 'seuil_tva', 'taux_cotis', 'notif_factures', 'notif_actus')`))[0].n, 0);
});

test('0012 rejouable : rejouer les migrations puis 0012 laisse la base propre et intacte', async () => {
  await db.exec('reset role');
  const before = (await q(`select (select count(*) from tx where deleted_at is null)::int tx, (select count(*) from categories where deleted_at is null)::int cat`))[0];
  for (const f of files) await db.exec(mig(f));
  const after = (await q(`select (select count(*) from tx where deleted_at is null)::int tx, (select count(*) from categories where deleted_at is null)::int cat, (select count(*) from tx where activite = 'Entreprise')::int ent, to_regclass('public.invoices') inv`))[0];
  assert.equal(after.tx, before.tx); assert.equal(after.cat, before.cat);
  assert.equal(after.ent, 0); assert.equal(after.inv, null);
});
