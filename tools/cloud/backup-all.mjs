#!/usr/bin/env node
// Sauvegarde complète (lecture seule) de toutes les tables publiques d'un projet Supabase dans backups/ (ignoré par Git, mode 600).
//   COCKPIT_ENV=dev node tools/cloud/backup-all.mjs [étiquette]      (prod : sans COCKPIT_ENV)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ENV_NAME, REF, loadEnv, need, sql } from './lib.mjs';
const env = loadEnv(); need(env, 'SUPABASE_ACCESS_TOKEN');
const label = (process.argv[2] || 'manuelle').replace(/[^a-z0-9-]/gi, '-');
const tables = (await sql(env, "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")).map((r) => r.table_name);
const out = { env: ENV_NAME, ref: REF, at: new Date().toISOString(), tables: {} };
for (const t of tables) {
  if (/^(fx_rates)$/.test(t)) continue;   // données publiques reconstituables
  const rows = await sql(env, `select coalesce(json_agg(x), '[]'::json) as rows from public."${t}" x`);
  out.tables[t] = rows[0].rows;
}
const dir = path.join(ROOT, 'backups'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = path.join(dir, `${label}-${ENV_NAME}-${out.at.slice(0, 10)}.json`);
fs.writeFileSync(file, JSON.stringify(out), { mode: 0o600 });
console.log(`Sauvegarde ${ENV_NAME} : ${tables.length} tables, ${Object.values(out.tables).reduce((s, r) => s + r.length, 0)} lignes → ${path.relative(ROOT, file)}`);
console.log(Object.entries(out.tables).filter(([, r]) => r.length).map(([t, r]) => `${t}:${r.length}`).join('  '));
