// Données de marché partagées (cours, taux, historiques) : utilisées par Bourse, le tableau de bord (santé, répartition)
// et Patrimoine (valeur du portefeuille ajoutée automatiquement). Un seul chargement pour tous les écrans.
import { sb } from './supa.js';
import { S, emit } from './state.js';
import { portfolio } from './core.js';
import { roleOf } from './roles.js';

export const M = { quotes: {}, fx: {}, hist: {}, loadedAt: 0, loading: false, error: '' };
export const fxOf = (d) => (d === 'EUR' ? 1 : d === 'MAD' ? S.P.taux : d === 'USD' || d === 'GBP' || d === 'CHF' ? (M.fx[d] || S.fx[d] || null) : M.fx[d] || null);
export const ordres = () => S.data.ordres || [];

export async function call(body) {
  const { data, error } = await sb.functions.invoke('bourse', { body });
  if (error) throw new Error(error.message || 'Service des cours indisponible');
  return data;
}

const WATCH = ['bourse', 'dashboard', 'wealth'];
export async function refreshQuotes(force = false) {
  const syms = [...new Set(ordres().map((o) => o.symbole))];
  if (!syms.length || M.loading || (!force && Date.now() - M.loadedAt < 60000)) return;
  M.loading = true; M.error = '';
  try {
    const { quotes } = await call({ action: 'quotes', symbols: syms });
    for (const q of quotes) M.quotes[q.symbole] = { prix: Number(q.prix), devise: q.devise, variation: q.veille ? Number(q.prix) / Number(q.veille) - 1 : null, nom: q.nom, maj: q.maj, stale: q.stale, place: q.place, secteur: q.secteur && q.secteur !== '-' ? q.secteur : '', industrie: q.industrie || '' };
    const curs = [...new Set(quotes.map((q) => q.devise).filter((d) => d !== 'EUR' && d !== 'MAD'))];
    if (curs.length) {
      const { data } = await sb.from('fx_rates').select('pair,rate,date').in('pair', curs.map((c) => `${c}/EUR`)).order('date', { ascending: false }).limit(200);
      for (const r of data || []) { const c = r.pair.split('/')[0]; if (!M.fx[c]) M.fx[c] = Number(r.rate); }
    }
    M.loadedAt = Date.now();
    loadHistory(syms);
  } catch (e) { M.error = e.message; }
  M.loading = false;
  if (WATCH.includes(S.route)) emit();
}
// Lance une actualisation en arrière-plan si les cours ont plus d'une minute (sans bloquer l'écran)
export function ensureQuotes() { if (Date.now() - M.loadedAt > 60000 && !M.loading) setTimeout(() => refreshQuotes(), 0); }

let histLoading = false;
async function loadHistory(syms) {
  if (histLoading) return;
  histLoading = true;
  try {
    await call({ action: 'history', symbols: syms });
    for (const s of syms) {
      const { data } = await sb.from('cours_hist').select('date,close').eq('symbole', s).order('date');
      M.hist[s] = (data || []).map((r) => ({ d: r.date, c: Number(r.close) }));
    }
    if (S.route === 'bourse') emit();
  } catch { /* historique facultatif */ }
  histLoading = false;
}

export const portfolioNow = () => portfolio(ordres(), M.quotes, fxOf);

// Valeur du portefeuille à une date (cours historiques hebdomadaires ; cours du jour pour aujourd'hui)
export function valueAt(at) {
  const os = ordres().filter((o) => o.date <= at);
  if (!os.length) return 0;
  const q = {};
  for (const s of new Set(os.map((o) => o.symbole))) {
    let c = null;
    for (const x of M.hist[s] || []) { if (x.d <= at) c = x.c; else break; }
    if (at >= S.today && M.quotes[s]) c = M.quotes[s].prix;
    if (c != null) q[s] = { prix: c, devise: (M.quotes[s] || {}).devise || (os.find((o) => o.symbole === s) || {}).devise || 'EUR' };
  }
  return portfolio(os, q, fxOf).total.value;
}

// ---------- secteurs ----------
export const SECTEURS_FR = {
  'Technology': 'Technologie', 'Communication Services': 'Communication & médias', 'Consumer Cyclical': 'Consommation cyclique', 'Consumer Defensive': 'Consommation de base',
  'Healthcare': 'Santé', 'Financial Services': 'Finance', 'Industrials': 'Industrie', 'Energy': 'Énergie', 'Utilities': 'Services publics', 'Real Estate': 'Immobilier coté', 'Basic Materials': 'Matériaux',
};
export const SECTEURS = ['Technologie', 'Communication & médias', 'Consommation cyclique', 'Consommation de base', 'Santé', 'Finance', 'Industrie', 'Énergie', 'Services publics', 'Immobilier coté', 'Matériaux', 'ETF / fonds diversifiés', 'Crypto', 'Obligations', 'Autre'];
// Secteur d'une position : celui choisi par l'utilisateur (ordre), sinon celui du marché (traduit), sinon selon le type
export function sectorOf(p) {
  const user = String(p.secteur || '').trim();
  if (user) return SECTEURS_FR[user] || user;
  const q = M.quotes[p.symbole];
  if (q && q.secteur) return SECTEURS_FR[q.secteur] || q.secteur;
  if (p.type === 'ETF' || p.type === 'Fonds') return 'ETF / fonds diversifiés';
  if (p.type === 'Crypto') return 'Crypto';
  if (p.type === 'Obligation') return 'Obligations';
  return 'Non classé';
}

// Comptes pris en compte dans le patrimoine : ceux qui existent encore dans « Mes comptes » (un compte supprimé ou renommé ne compte plus,
// même s'il reste dans d'anciens relevés) et qui ne portent pas le nom d'un projet immobilier (le projet est compté une seule fois, dans « Immobilier »).
export function eligibleAccounts() {
  const projets = new Set((S.data.projets || []).filter((x) => (x.type || 'Immobilier') === 'Immobilier').map((x) => x.nom.trim().toLowerCase()));
  return S.data.accounts.filter((a) => !projets.has(String(a.nom).trim().toLowerCase()));
}
// Dernier solde connu de chaque compte à une date (ou aujourd'hui) : un compte laissé vide dans un relevé garde son dernier solde
export function accountsAt(date = '9999-12-31') {
  const names = new Map(eligibleAccounts().map((a) => [a.nom, a]));
  const latest = new Map();
  for (const x of [...S.data.snapshots].filter((y) => y.date <= date && names.has(y.compte)).sort((a, b) => (a.date < b.date ? -1 : 1))) latest.set(x.compte, x);
  return [...latest.values()].map((x) => ({ compte: x.compte, dispo: names.get(x.compte).dispo === 'Oui', solde: x.solde, devise: x.devise, soldeEur: x.soldeEur, date: x.date }));
}
export const comptesAt = (date) => accountsAt(date).reduce((s0, a) => s0 + a.soldeEur, 0);

// Immobilier, ma part, en euros : (valeur estimée du projet, sinon prix de revient net) − dettes + trésorerie du projet, × ma part
export function immoParts() {
  const toMad = (t) => (t.devise === 'MAD' ? t.montant : t.montantEur / S.P.taux);
  return (S.data.projets || []).filter((x) => (x.type || 'Immobilier') === 'Immobilier').map((p) => {
    const tx = S.data.tx.filter((t) => t.projetId === p.id);
    const sum0 = (f) => tx.filter(f).reduce((s0, t) => s0 + toMad(t), 0);
    const cout = tx.filter((t) => t.nature === 'Investissement').reduce((s0, t) => s0 + (t.sens === 'Dépense' ? 1 : -1) * toMad(t), 0);
    const dette = sum0((t) => roleOf(t) === 'pret' && t.sens === 'Revenu') - sum0((t) => roleOf(t) === 'remb_pret' && t.sens === 'Dépense');
    const treso = tx.reduce((s0, t) => s0 + (t.sens === 'Revenu' ? 1 : -1) * toMad(t), 0);
    const valeur = Number(p.meta && p.meta.valeur) || cout;
    const part = Number(p.uid && S.user && p.uid !== S.user.id ? (S.memberships.find((m) => m.projet_id === p.id) || { part: p.part }).part : p.part);
    const equityMad = valeur - Math.max(0, dette) + treso;
    return { id: p.id, nom: p.nom, part, valeurMad: valeur, detteMad: Math.max(0, dette), tresoMad: treso, estimee: !!(p.meta && p.meta.valeur), mineEur: equityMad * part * S.P.taux };
  });
}

// ---------- patrimoine net : comptes (dernier relevé) + bourse + immobilier (ma part) ----------
export function netWorthParts() {
  const acc = accountsAt();
  const liquide = acc.filter((a) => a.dispo).reduce((s0, a) => s0 + a.soldeEur, 0), bloque = acc.filter((a) => !a.dispo).reduce((s0, a) => s0 + a.soldeEur, 0);
  const bourse = portfolioNow().total.value || 0;
  const immoList = immoParts(), immo = immoList.reduce((s0, p) => s0 + p.mineEur, 0);
  return { liquide, bloque, bourse, immo, immoList, comptes: liquide + bloque, net: liquide + bloque + bourse, global: liquide + bloque + bourse + immo };
}
