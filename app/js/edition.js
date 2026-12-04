// Éditions de l'application : un seul code, trois applications publiées (même compte, mêmes données) :
//   • full  : Cockpit (application complète historique, cockpit-finances.pages.dev)
//   • perso : Finance — suivi perso simple : revenus, dépenses, résultat, cashflow, patrimoine (bourse : page dédiée ; immobilier en lecture)
//   • pro   : Finance Pro — projets : entreprise, bourse, conseils, impôt, objectifs, actualités
//   • immo  : Finance Immo — immobilier uniquement : projets, loyers, locataires, associés, reporting immobilier
// L'édition est fixée au build (variable EDITION de Cloudflare Pages → config.js).
import { CONFIG } from '../config.js';

export const EDITION = ['perso', 'pro', 'immo'].includes(CONFIG.edition) ? CONFIG.edition : 'full';
export const isPerso = EDITION === 'perso', isPro = EDITION === 'pro', isImmo = EDITION === 'immo', isFull = EDITION === 'full';

const DEF = {
  full: { name: 'Cockpit', glyph: 'chart', defaultUi: 'complet', activities: ['Perso', 'Entreprise', 'Immobilier'], home: 'dashboard',
    routes: null, main: ['dashboard', 'ops', 'immo', 'wealth', 'reco'], tabs: ['dashboard', 'ops', '+', 'immo', 'more'] },
  perso: { name: 'Finance', glyph: 'wallet', defaultUi: 'simple', activities: ['Perso'], home: 'dashboard',
    routes: ['dashboard', 'report', 'ops', 'imports', 'wealth', 'bourse', 'recurring', 'settings'], main: ['dashboard', 'report', 'ops', 'imports', 'wealth', 'bourse', 'recurring', 'settings'], tabs: ['dashboard', 'report', '+', 'ops', 'more'] },
  pro: { name: 'Finance Pro', glyph: 'brief', defaultUi: 'complet', activities: ['Entreprise'], home: 'dashboard',
    routes: ['dashboard', 'entreprise', 'bourse', 'reco', 'ops', 'impot', 'goals', 'news', 'wealth', 'recurring', 'settings'], main: ['dashboard', 'entreprise', 'bourse', 'reco'], tabs: ['dashboard', 'entreprise', '+', 'bourse', 'more'] },
  immo: { name: 'Finance Immo', glyph: 'building', defaultUi: 'complet', activities: ['Immobilier'], home: 'immo',
    routes: ['immo', 'loyers', 'report', 'ops', 'recurring', 'settings'], main: ['immo', 'loyers', 'report', 'ops', 'recurring', 'settings'], tabs: ['immo', 'loyers', '+', 'ops', 'more'] },
};
export const ED = DEF[EDITION];
export const hasRoute = (k) => !ED.routes || ED.routes.includes(k);
export const allowsActivity = (a) => ED.activities.includes(a);

// Activité affichée : Finance = toujours Perso ; Finance Pro = Tout (immobilier + entreprise), Immobilier ou Entreprise
export function normActivity(a) {
  if (isPerso) return 'Perso';
  if (isImmo) return 'Immobilier';
  if (isPro) return ['Entreprise', 'Bourse'].includes(a) ? a : 'Tout';
  return a || 'Tout';
}

// À quelle application appartient une alerte / une notification
const PERSO_IDS = /^(imports|releve|saisie|budget|projection)/;
const IMMO_IDS = /^(loyers|elec|occupation|associes)/;
const ALL_IDS = /^(recurrents|rappel)/;
export function alertApp(id = '') { return PERSO_IDS.test(id) ? 'perso' : IMMO_IDS.test(id) ? 'immo' : ALL_IDS.test(id) ? 'all' : 'pro'; }
export const alertVisible = (a) => isFull || alertApp(a.id) === 'all' || alertApp(a.id) === EDITION;

// Réglages de notifications proposés dans chaque application
const NOTIF_APP = { budget: 'perso', projection: 'perso', saisie: 'perso', releve: 'perso', imports: 'perso', recurrents: 'all', factures: 'pro', jours: 'pro', loyers: 'immo', echeances: 'all', provision: 'pro', elec: 'immo', declarations: 'pro', briefing: 'pro' };
export const notifVisible = (k) => isFull || (NOTIF_APP[k] || 'all') === 'all' || NOTIF_APP[k] === EDITION;

// Adresses des applications (liens entre elles) : version dev si on est sur une adresse « -dev »
export function appUrl(ed) {
  const dev = /-dev\.pages\.dev$/.test(location.hostname);
  const host = { full: 'cockpit-finances', perso: 'finance-mh', pro: 'finance-pro-mh', immo: 'finance-immo-mh' }[ed];
  return `https://${host}${dev ? '-dev' : ''}.pages.dev`;
}
