// LECTURE SEULE : calcule le plan « que faire de mon argent » sur les vraies données du compte réel (aucune écriture).
// Sert au rapport de recommandations. node tools/cloud/plan-perso.mjs  (prod par défaut ; COCKPIT_ENV=dev pour dev)
import { loadEnv, sql, ENV_NAME } from './lib.mjs';
import { cashflowSeries, portfolio } from '../../app/js/core.js';
import { planArgent, diagnosticPortefeuille, analyseTitre, classerZones } from '../../app/js/reco.js';
import { resolveBareme, computeTax, inputFromFlat } from '../../app/js/impot.js';
import IMMO from '../../app/js/reco-immo-data.js';

const env = loadEnv();
const q = async (s) => { const r = await sql(env, s); if (!Array.isArray(r)) throw new Error(JSON.stringify(r).slice(0, 300)); return r; };
// compte analysé : OWNER_ID du .env s'il existe, sinon le compte réel qui a le plus d'opérations
const users = await q(`select u.id, (select count(*) from public.tx t where t.user_id = u.id)::int n from auth.users u where u.email not like '%@cockpit.test' order by n desc`);
const U = env.OWNER_ID && users.some((x) => x.id === env.OWNER_ID) ? env.OWNER_ID : (users[0] || {}).id;
if (!U) { console.log('Aucun compte réel.'); process.exit(1); }
const today = new Date().toISOString().slice(0, 10), cur = today.slice(0, 7);
const addM = (k, n) => { const d = new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const from = addM(cur, -12), to = addM(cur, -1);

const projets = await q(`select id, nom, type, part, meta from public.projets where user_id = '${U}' and deleted_at is null`);
const projNames = new Set(projets.filter((p) => (p.type || 'Immobilier') === 'Immobilier').map((p) => p.nom.trim().toLowerCase()));
const accounts = (await q(`select nom, devise, dispo from public.accounts where user_id = '${U}' and deleted_at is null`)).filter((a) => !projNames.has(a.nom.trim().toLowerCase()));
const snaps = await q(`select distinct on (compte) compte, date::text, solde::float, devise, solde_eur::float from public.snapshots where user_id = '${U}' and deleted_at is null order by compte, date desc`);
const accSet = new Map(accounts.map((a) => [a.nom, a]));
const last = snaps.filter((s) => accSet.has(s.compte));
const liquide = last.filter((s) => accSet.get(s.compte).dispo === 'Oui').reduce((t, s) => t + s.solde_eur, 0);
const bloque = last.filter((s) => accSet.get(s.compte).dispo !== 'Oui').reduce((t, s) => t + s.solde_eur, 0);

const tx = (await q(`select date::text, activite, sens, categorie, montant::float, devise, montant_eur::float as "montantEur", nature, projet_id as "projetId", taux::float from public.tx where user_id = '${U}' and deleted_at is null`));
const perso = tx.filter((t) => t.activite === 'Perso');
const ser = cashflowSeries(perso, { upTo: to }).filter((m) => m.month >= from);
const n = Math.max(1, ser.length);
const rev = ser.reduce((s, m) => s + m.revenus, 0) / n, dep = ser.reduce((s, m) => s + m.depenses + m.impotsDeduits, 0) / n, inv = ser.reduce((s, m) => s + m.invest, 0) / n;
const med = (a) => { const b = [...a].sort((x, y) => x - y), k = b.length >> 1; return b.length ? (b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2) : 0; };
const depMed = med(ser.map((m) => m.depenses + m.impotsDeduits));
const salaire = perso.filter((t) => t.sens === 'Revenu' && t.categorie === 'Salaire & primes' && t.date.slice(0, 7) >= from && t.date.slice(0, 7) <= to).reduce((s, t) => s + t.montantEur, 0) * (12 / n);
const madTx = tx.filter((t) => t.devise === 'MAD' && t.taux > 0 && t.taux !== 1).sort((a, b) => (a.date < b.date ? 1 : -1));
const taux = madTx.length ? madTx[0].taux : 0.092;

// immobilier, ma part (même formule que l'application)
const immoList = projets.filter((p) => (p.type || 'Immobilier') === 'Immobilier').map((p) => {
  const t = tx.filter((x) => x.projetId === p.id), toMad = (x) => (x.devise === 'MAD' ? x.montant : x.montantEur / taux);
  const s0 = (f) => t.filter(f).reduce((a, x) => a + toMad(x), 0);
  const cout = t.filter((x) => x.nature === 'Investissement').reduce((a, x) => a + (x.sens === 'Dépense' ? 1 : -1) * toMad(x), 0);
  const dette = s0((x) => x.categorie === 'Prêt reçu' && x.sens === 'Revenu') - s0((x) => x.categorie === 'Remboursement prêt' && x.sens === 'Dépense');
  const treso = t.reduce((a, x) => a + (x.sens === 'Revenu' ? 1 : -1) * toMad(x), 0);
  const valeur = Number(p.meta && p.meta.valeur) || cout;
  return { nom: p.nom, part: Number(p.part), mineEur: (valeur - Math.max(0, dette) + treso) * Number(p.part) * taux, loyersAn: t.filter((x) => x.categorie === 'Loyer' && x.date >= `${+cur.slice(0, 4) - 1}${cur.slice(4)}`).reduce((a, x) => a + x.montantEur, 0) };
});
const immo = immoList.reduce((s, p) => s + p.mineEur, 0);

// bourse
const ordres = await q(`select date::text, symbole, nom, type, compte, sens, quantite::float, prix::float, frais::float, devise, secteur from public.ordres where user_id = '${U}' and deleted_at is null`);
const syms = [...new Set(ordres.map((o) => o.symbole))];
const cours = syms.length ? await q(`select symbole, prix::float, devise, secteur from public.cours where symbole in (${syms.map((s) => `'${s.replace(/'/g, "''")}'`).join(',')})`) : [];
const fxRows = await q(`select distinct on (pair) pair, rate::float from public.fx_rates order by pair, date desc`);
const fx = Object.fromEntries(fxRows.map((r) => [r.pair.split('/')[0], r.rate]));
const fxOf = (d) => (d === 'EUR' ? 1 : d === 'MAD' ? taux : d === 'GBX' ? (fx.GBP || 1.15) / 100 : fx[d] || null);
const quotes = Object.fromEntries(cours.map((c) => [c.symbole, { prix: c.prix, devise: c.devise }]));
const pf = portfolio(ordres, quotes, fxOf);
const positions = pf.open.map((p) => ({ symbole: p.symbole, nom: p.nom, type: p.type, valeur: p.value ?? p.cost, secteur: p.secteur || (cours.find((c) => c.symbole === p.symbole) || {}).secteur || '', compte: p.compte, latentPct: p.latentPct }));
const diag = diagnosticPortefeuille(positions);

// impôt : tranche marginale estimée (infos fiscales saisies, sinon salaires)
let tmi = null;
try {
  const fis = await q(`select annee, data from public.fiscal where user_id = '${U}' and deleted_at is null order by annee desc limit 1`);
  const year = +cur.slice(0, 4);
  const { input } = inputFromFlat((fis[0] && fis[0].data) || {}, { salaire1: Math.round(salaire) }, []);
  tmi = computeTax(input, resolveBareme(year, {})).tmi;
} catch (e) { console.log('impôt :', e.message); }
const objectifs = await q(`select nom, type, cible::float, devise, echeance::text, depart::float, actif from public.objectifs where user_id = '${U}' and deleted_at is null`);
const params = Object.fromEntries((await q(`select cle, valeur from public.params where user_id = '${U}' and deleted_at is null and cle like 'reco_%'`)).map((p) => [p.cle, p.valeur]));
const lim = addM(cur, 24);
const besoins = objectifs.filter((o) => o.actif !== 'Non' && o.echeance && o.echeance.slice(0, 7) >= cur && o.echeance.slice(0, 7) <= lim).reduce((s, o) => s + Math.max(0, o.cible - o.depart) * (o.devise === 'MAD' ? taux : 1), 0);

const i = { liquide, bloque, bourse: pf.total.value, immo, depMensuelles: depMed || dep, revMensuels: rev, epargneMensuelle: rev - dep, salaireAnnuel: salaire, tmi, profil: params.reco_profil || 'equilibre', moisPrecaution: Number(params.reco_mois_precaution || 6), besoinsCourtTerme: besoins,
  pea: pf.open.filter((p) => p.compte === 'PEA').reduce((s, p) => s + p.cost, 0), concentration: diag.concentration, aEtf: positions.length ? diag.aEtf : undefined };
const p = planArgent(i);
const r = (v) => Math.round(v);
console.log(JSON.stringify({ env: ENV_NAME, nMois: ser.length, taux, entrees: { ...i, liquide: r(liquide), bloque: r(bloque), bourse: r(i.bourse), immo: r(immo), depMensuelles: r(depMed), depMoyennes: r(dep), revMensuels: r(rev), epargneMensuelle: r(i.epargneMensuelle), investMensuel: r(inv), salaireAnnuel: r(salaire) },
  comptes: last.map((s) => ({ compte: s.compte, date: s.date, eur: r(s.solde_eur), dispo: accSet.get(s.compte).dispo })),
  immo: immoList.map((x) => ({ ...x, mineEur: r(x.mineEur), loyersAn: r(x.loyersAn) })),
  portefeuille: positions.map((x) => ({ ...x, valeur: r(x.valeur), poids: Math.round((x.valeur / (pf.total.value || 1)) * 100) })), diag: diag.points,
  objectifs, mois: ser.map((m) => ({ m: m.month, rev: r(m.revenus), dep: r(m.depenses), inv: r(m.invest), imp: r(m.impotsDeduits) })),
  plan: { precautionCible: p.precautionCible, manque: p.precautionManque, mensuelPrecaution: p.mensuelPrecaution, moisPrecautionRestants: p.moisPrecautionRestants, excedent: p.excedent, mensuelInvesti: p.mensuelInvesti, economieImpot: p.economieImpot, plafondPer: p.plafondPer, rendementMoyen: p.rendementMoyen,
    allocation: p.allocation.map((a) => ({ poche: a.label, pct: Math.round(a.pct * 100), montant: a.montant, mensuel: a.mensuel })), actions: p.actions.map((a) => a.titre + ' — ' + a.texte), dans10ans: p.projection[10] },
  topZones: classerZones(IMMO.zones, { tauxMad: taux }).slice(0, 8).map((z) => `${z.ville} ${z.zone} ${(z.net * 100).toFixed(1)} % net`) }, null, 1));
