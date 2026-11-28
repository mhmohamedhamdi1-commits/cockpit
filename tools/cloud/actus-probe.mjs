#!/usr/bin/env node
// Sonde les flux d'actualités et les marchés pour de vrai (réseau) : quels flux répondent, combien d'articles récents, et le texte
// de la notification du matin qu'on obtiendrait. Aucun accès à Supabase ni au .env.
//   export NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt   (proxy d'entreprise)
//   node tools/cloud/actus-probe.mjs [--json]
import { FEEDS, MARCHES, collectFeeds, collectMarches, keywordsFromData, composeBriefing, forYou, ago, CAT_BY_ID, DEFAULT_INTERETS } from '../../app/js/actus.js';
const t0 = Date.now();
const { items, report } = await collectFeeds(FEEDS, { timeoutMs: 10000 });
const { marches, errors } = await collectMarches(MARCHES);
const ok = report.filter((r) => r.ok), ko = report.filter((r) => !r.ok);
console.log(`Flux : ${ok.length}/${report.length} répondent, ${items.length} articles uniques des 7 derniers jours (${Math.round((Date.now() - t0) / 100) / 10} s)`);
for (const r of report) console.log(`${r.ok ? '✅' : '❌'} ${r.categorie.padEnd(10)} ${r.id.padEnd(20)} ${r.ok ? r.n + ' articles' : r.error}  (${r.ms} ms)`);
console.log(`\nMarchés : ${marches.length}/${MARCHES.length}${errors.length ? ' — erreurs : ' + errors.join(' | ') : ''}`);
for (const m of marches) console.log(`  ${m.label.padEnd(8)} ${m.prix}  veille ${m.veille}  ${m.devise}`);
const byCat = {}; for (const i of items) byCat[i.categorie] = (byCat[i.categorie] || 0) + 1;
console.log('\nArticles par catégorie :', Object.entries(byCat).map(([k, v]) => `${CAT_BY_ID[k].short} ${v}`).join(' · '));
// exemple pour un profil proche de celui de Mohamed
const data = { ordres: [{ nom: 'Alphabet Inc.' }, { nom: 'Amundi MSCI World' }, { nom: 'Airbus SE' }], clients: [{ nom: 'Talan (Givenchy)' }], projets: [{ type: 'Entreprise', nom: 'Micro-entreprise' }, { type: 'Immobilier', nom: 'Amal 1', devise: 'MAD' }] };
const kw = keywordsFromData(data, DEFAULT_INTERETS);
const today = new Date().toISOString().slice(0, 10);
const b = composeBriefing({ marches, items, keywords: kw, today });
console.log(`\n── Notification (${b.body.length} caractères) ──\n${b.title}\n${b.body}`);
console.log('\n── Pour toi ──');
for (const it of forYou(items, kw, { n: 8 })) console.log(`• [${CAT_BY_ID[it.categorie].short}] ${it.titre.slice(0, 90)} — ${it.source}, ${ago(it.publie)}${it.reasons.length ? '  ⇒ ' + it.reasons.join(', ') : ''}`);
if (process.argv.includes('--json')) console.log(JSON.stringify({ report, marches }, null, 1));
process.exit(ok.length >= Math.ceil(report.length * 0.6) ? 0 : 1);
