// Vigie — droits de la base (PGlite) : lecture de SES lignes seulement, aal2 obligatoire, aucune écriture client.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
let db;
const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.jwt(), auth.uid() to anon, authenticated;
insert into auth.users values ('${A}'), ('${B}');`;
async function as(uid, aal = 'aal2') {
  await db.exec('reset role');
  if (uid === 'service') { await db.exec(`select set_config('request.jwt.claims', '', false); set role service_role;`); return; }
  if (!uid) { await db.exec(`select set_config('request.jwt.claims', '', false); set role anon;`); return; }
  await db.exec(`select set_config('request.jwt.claims', '${JSON.stringify({ sub: uid, aal, role: 'authenticated' })}', false); set role authenticated;`);
}
const q = async (sql, p) => (await db.query(sql, p)).rows;
async function denied(p) { try { await p; } catch (e) { return e; } assert.fail('aurait dû être refusé'); }

before(async () => {
  db = new PGlite();
  await db.exec(STUB);
  const sql = readFileSync(new URL('../supabase/migrations/0014_vigie.sql', import.meta.url), 'utf8');
  const live = readFileSync(new URL('../supabase/migrations/0015_vigie_live.sql', import.meta.url), 'utf8');
  for (let k = 0; k < 2; k++) { await db.exec(sql); await db.exec(live); }   // rejouables (chaque déploiement réexécute les migrations)
  await as('service');
  await db.exec(`insert into vigie_instruments(symbol, name, type) values ('TTE.PAR', 'TotalEnergies', 'action');
    insert into vigie_bars(symbol, day, c) values ('TTE.PAR', '2026-12-03', 80.5);
    insert into vigie_usage values ('2026-12-04', 3);
    insert into vigie_watchlist(user_id, symbol) values ('${A}', 'TTE.PAR'), ('${B}', 'TTE.PAR');
    insert into vigie_cash(user_id, type, amount, day) values ('${A}', 'depot', 1000, '2026-12-01'), ('${B}', 'depot', 50, '2026-12-01');
    insert into vigie_orders(id, user_id, status, origin, symbol, expires_at) values ('aaaaaaaa-0000-4000-8000-000000000001', '${A}', 'propose', 'proposition', 'TTE.PAR', now());
    insert into vigie_instruments(symbol, name, type) values ('^GSPC', 'S&P 500', 'indice'), ('EURUSD=X', 'EUR/USD', 'devise');
    insert into vigie_series(symbol, bars, fetched_on) values ('TTE.PAR', '{"d":[]}', '2026-12-04');
    insert into vigie_opportunities(symbol, status, score, analysis) values ('TTE.PAR', 'active', 80, '{}');
    insert into vigie_scans(universe) values (2800);
    insert into vigie_kv(key, value) values ('yahoo', '{"crumb":"secret"}');`);
});

test('lecture : ses propres lignes seulement ; données de marché lisibles par tous les connectés', async () => {
  await as(A);
  assert.deepEqual((await q('select amount::float from vigie_cash')).map((r) => r.amount), [1000]);
  assert.equal((await q('select * from vigie_watchlist')).length, 1);
  assert.equal((await q('select * from vigie_orders')).length, 1);
  assert.equal((await q('select * from vigie_bars')).length, 1);
  await as(B);
  assert.equal((await q('select * from vigie_orders')).length, 0);
  assert.deepEqual((await q('select amount::float from vigie_cash')).map((r) => r.amount), [50]);
});

test('sans double authentification (aal1) ou anonyme : rien n\'est lisible', async () => {
  await as(A, 'aal1');
  assert.equal((await q('select * from vigie_cash')).length, 0);
  assert.equal((await q('select * from vigie_bars')).length, 0);
  await as(null);
  await denied(q('select * from vigie_cash'));
});

test('aucune écriture côté client (tout passe par la fonction serveur)', async () => {
  await as(A);
  await denied(q(`insert into vigie_cash(user_id, type, amount, day) values ('${A}', 'depot', 1, '2026-12-01')`));
  await denied(q(`update vigie_orders set status = 'approuve'`));
  await denied(q('delete from vigie_watchlist'));
  await denied(q(`insert into vigie_bars(symbol, day, c) values ('TTE.PAR', '2026-12-04', 1)`));
  await denied(q('select * from vigie_usage'));
});

test('contraintes : statut, montant, quantité', async () => {
  await as('service');
  await denied(q(`insert into vigie_cash(user_id, type, amount, day) values ('${A}', 'depot', -5, '2026-12-01')`));
  await denied(q(`insert into vigie_orders(user_id, status, origin, symbol, expires_at) values ('${A}', 'envoye', 'proposition', 'TTE.PAR', now())`));
  await denied(q(`insert into vigie_instruments(symbol, name, type) values ('BAD', 'Obligation', 'obligation')`));
});

test('marché en direct : opportunités, historiques, balayages lisibles (aal2) ; jeton de session de la source invisible', async () => {
  await as(A);
  assert.equal((await q('select * from vigie_opportunities')).length, 1);
  assert.equal((await q('select * from vigie_series')).length, 1);
  assert.equal((await q('select * from vigie_scans')).length, 1);
  await denied(q('select * from vigie_kv'));
  await denied(q(`insert into vigie_opportunities(symbol, status, score, analysis) values ('X', 'active', 1, '{}')`));
  await as(A, 'aal1');
  assert.equal((await q('select * from vigie_opportunities')).length, 0);
});

test('exécutions multi-devises : devise et taux enregistrés, taux strictement positif', async () => {
  await as('service');
  await db.exec(`insert into vigie_fills(user_id, order_id, symbol, side, qty, price, fees, day, currency, fx) values ('${A}', 'aaaaaaaa-0000-4000-8000-000000000001', 'AAPL', 'achat', 2, 200, 1, '2026-12-04', 'USD', 0.92)`);
  await denied(q(`insert into vigie_fills(user_id, order_id, symbol, side, qty, price, day, currency, fx) values ('${A}', 'aaaaaaaa-0000-4000-8000-000000000001', 'AAPL', 'achat', 2, 200, '2026-12-04', 'USD', 0)`));
  await as(A);
  assert.equal(Number((await q(`select fx from vigie_fills where symbol = 'AAPL'`))[0].fx), 0.92);
});
