// Éditions de l'application : un seul code, deux applications publiées (même compte, mêmes données) :
//   • perso : Finance — suivi perso : revenus, dépenses, résultat, cashflow, patrimoine (bourse en lecture, page Bourse dédiée)
//             + brique indépendante « Vigie » (aide à la décision bourse, tables vigie_*, aucune donnée Finance partagée)
//   • immo  : Finance Immo — immobilier uniquement : projets, loyers, locataires, associés, reporting immobilier
// L'édition est fixée au build (variable EDITION de Cloudflare Pages → config.js) ; sans valeur valide : perso.
import { CONFIG } from '../config.js';

export const EDITION = CONFIG.edition === 'immo' ? 'immo' : 'perso';
export const isPerso = EDITION === 'perso', isImmo = EDITION === 'immo';

const DEF = {
  perso: { name: 'Finance', glyph: 'wallet', defaultUi: 'simple', activities: ['Perso'], home: 'dashboard',
    routes: ['dashboard', 'report', 'ops', 'imports', 'wealth', 'bourse', 'vigie', 'recurring', 'settings'], main: ['dashboard', 'report', 'ops', 'imports', 'wealth', 'bourse', 'vigie', 'recurring', 'settings'], tabs: ['dashboard', 'report', '+', 'ops', 'more'] },
  // Finance Immo : gestion locative complète (barre latérale Bureau → Outils), l'ancien écran « Loyers » redirige vers Finances
  immo: { name: 'Finance Immo', glyph: 'building', defaultUi: 'complet', activities: ['Immobilier'], home: 'immo',
    routes: ['immo', 'biens', 'locations', 'locataires', 'finances', 'documents', 'outils', 'report', 'ops', 'recurring', 'settings'],
    main: ['immo', 'biens', 'locations', 'locataires', 'finances', 'documents', 'outils', 'settings'], tabs: ['immo', 'finances', '+', 'locations', 'more'] },
};
export const ED = DEF[EDITION];
export const hasRoute = (k) => ED.routes.includes(k);
export const allowsActivity = (a) => ED.activities.includes(a);

// Activité affichée : Finance = toujours Perso ; Finance Immo = toujours Immobilier
export const normActivity = () => (isImmo ? 'Immobilier' : 'Perso');

// À quelle application appartient une alerte / une notification
const PERSO_IDS = /^(imports|releve|saisie|budget|projection)/;
const IMMO_IDS = /^(loyers|elec|occupation|associes|revision|bail)/;
const ALL_IDS = /^(recurrents|rappel)/;
export function alertApp(id = '') { return PERSO_IDS.test(id) ? 'perso' : IMMO_IDS.test(id) ? 'immo' : ALL_IDS.test(id) ? 'all' : 'perso'; }
export const alertVisible = (a) => alertApp(a.id) === 'all' || alertApp(a.id) === EDITION;

// Réglages de notifications proposés dans chaque application
const NOTIF_APP = { budget: 'perso', projection: 'perso', saisie: 'perso', releve: 'perso', imports: 'perso', recurrents: 'all', echeances: 'all', loyers: 'immo', elec: 'immo' };
export const notifVisible = (k) => (NOTIF_APP[k] || 'all') === 'all' || NOTIF_APP[k] === EDITION;
