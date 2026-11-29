// Éditions de l'application : un seul code, trois applications publiées (même compte, mêmes données) :
//   • full  : Cockpit (application complète historique, cockpit-finances.pages.dev)
//   • perso : Finance — suivi perso simple : revenus, dépenses, résultat, cashflow, patrimoine (bourse et immobilier en lecture)
//   • pro   : Finance Pro — projets : immobilier, entreprise, bourse, conseils, impôt, objectifs, actualités
// L'édition est fixée au build (variable EDITION de Cloudflare Pages → config.js).
import { CONFIG } from '../config.js';

export const EDITION = ['perso', 'pro'].includes(CONFIG.edition) ? CONFIG.edition : 'full';
export const isPerso = EDITION === 'perso', isPro = EDITION === 'pro', isFull = EDITION === 'full';

const DEF = {
  full: { name: 'Cockpit', glyph: 'chart', defaultUi: 'complet', activities: ['Perso', 'Entreprise', 'Immobilier'],
    routes: null, main: ['dashboard', 'ops', 'immo', 'wealth', 'reco'], tabs: ['dashboard', 'ops', '+', 'immo', 'more'] },
  perso: { name: 'Finance', glyph: 'wallet', defaultUi: 'simple', activities: ['Perso'],
    routes: ['dashboard', 'ops', 'imports', 'wealth', 'recurring', 'settings'], main: ['dashboard', 'ops', 'wealth', 'recurring', 'settings'], tabs: ['dashboard', 'ops', '+', 'wealth', 'more'] },
  pro: { name: 'Finance Pro', glyph: 'brief', defaultUi: 'complet', activities: ['Immobilier', 'Entreprise'],
    routes: ['dashboard', 'immo', 'entreprise', 'bourse', 'reco', 'ops', 'impot', 'goals', 'news', 'wealth', 'recurring', 'settings'], main: ['dashboard', 'immo', 'entreprise', 'bourse', 'reco'], tabs: ['dashboard', 'immo', '+', 'bourse', 'more'] },
};
export const ED = DEF[EDITION];
export const hasRoute = (k) => !ED.routes || ED.routes.includes(k);
export const allowsActivity = (a) => ED.activities.includes(a);

// Activité affichée : Finance = toujours Perso ; Finance Pro = Tout (immobilier + entreprise), Immobilier ou Entreprise
export function normActivity(a) {
  if (isPerso) return 'Perso';
  if (isPro) return ['Immobilier', 'Entreprise', 'Bourse'].includes(a) ? a : 'Tout';
  return a || 'Tout';
}

// À quelle application appartient une alerte / une notification
const PERSO_IDS = /^(ecart_dispo|imports|releve|saisie)/;
const BOTH_IDS = /^(recurrents|rappel)/;
export function alertApp(id = '') { return PERSO_IDS.test(id) ? 'perso' : BOTH_IDS.test(id) ? 'both' : 'pro'; }
export const alertVisible = (a) => isFull || alertApp(a.id) === 'both' || alertApp(a.id) === EDITION;

// Réglages de notifications proposés dans chaque application
const NOTIF_APP = { saisie: 'perso', releve: 'perso', imports: 'perso', recurrents: 'both', factures: 'pro', jours: 'pro', loyers: 'pro', echeances: 'pro', provision: 'pro', elec: 'pro', declarations: 'pro', briefing: 'pro' };
export const notifVisible = (k) => isFull || (NOTIF_APP[k] || 'both') === 'both' || NOTIF_APP[k] === EDITION;
