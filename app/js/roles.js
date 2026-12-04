// Rôles des catégories : à quoi sert une catégorie dans les calculs, indépendamment de son libellé (module PUR : aucun DOM).
// Une catégorie a un CODE immuable (categories.code) et peut porter un RÔLE (categories.role). Les formules testent le rôle de l'opération
// (t.role, posé par annotateRoles) : renommer « Loyer » en « Loyers perçus » ne change aucun calcul.
// Copié tel quel dans supabase/functions/_shared (utilisé par les notifications).

// id → { label, activite, sens, help } ; l'ordre est celui de la liste proposée dans Paramètres › Catégories
export const ROLES = [
  { id: 'invest', label: 'Placement / projet (hors résultat)', activite: 'Perso', sens: 'Dépense', help: 'Bourse, immobilier, société… : déduit du cashflow comme un investissement, pas comme une dépense courante' },
  { id: 'impot', label: 'Impôt', activite: 'Perso', sens: 'Dépense', help: 'Impôt sur le revenu, taxes : déduit à part dans le cashflow' },
  { id: 'logement', label: 'Logement', activite: 'Perso', sens: 'Dépense', help: 'Compte dans le « poids du logement » de ta santé financière' },
  { id: 'exceptionnel', label: 'Dépense exceptionnelle', activite: 'Perso', sens: 'Dépense', help: 'Voyages, équipement… : ligne « exceptionnelle » du Reporting' },
  { id: 'ajustement', label: 'Ajustement de trésorerie', activite: 'Perso', sens: null, help: 'Opérations créées pour aligner le cashflow sur ta banque' },
  { id: 'rev_travail', label: 'Revenu du travail', activite: 'Perso', sens: 'Revenu', help: 'Ligne « Revenu entreprise / salaire » du Reporting' },
  { id: 'rev_immo', label: 'Revenu immobilier', activite: 'Perso', sens: 'Revenu', help: 'Ligne « Revenu immobilier » du Reporting' },
  { id: 'rev_bourse', label: 'Revenu boursier', activite: 'Perso', sens: 'Revenu', help: 'Ligne « Revenu boursier » du Reporting' },
  { id: 'rev_ecommerce', label: 'Revenu e-commerce', activite: 'Perso', sens: 'Revenu', help: 'Ligne « e-commerce » du Reporting' },
  { id: 'rev_football', label: 'Revenu football', activite: 'Perso', sens: 'Revenu', help: 'Ligne « Revenu football » du Reporting' },
  { id: 'loyer', label: 'Loyer encaissé', activite: 'Immobilier', sens: 'Revenu', help: 'Suivi des loyers payés / en retard, rendement' },
  { id: 'charges_refact', label: 'Charges refacturées', activite: 'Immobilier', sens: 'Revenu', help: 'Eau, électricité, ménage refacturés aux locataires' },
  { id: 'eau_elec', label: 'Eau et électricité', activite: 'Immobilier', sens: 'Dépense', help: 'Rappel mensuel de la facture d’électricité' },
  { id: 'pret', label: 'Prêt reçu', activite: 'Immobilier', sens: 'Revenu', help: 'Dette du projet' },
  { id: 'remb_pret', label: 'Remboursement de prêt', activite: 'Immobilier', sens: 'Dépense', help: 'Diminue la dette, compte dans le cash-flow' },
  { id: 'apport', label: 'Apport en capital', activite: 'Immobilier', sens: 'Revenu', help: 'Apports des associés' },
  { id: 'distribution', label: 'Distribution aux associés', activite: 'Immobilier', sens: 'Dépense', help: 'Retraits des associés' },
  { id: 'caution_in', label: 'Caution reçue', activite: 'Immobilier', sens: 'Revenu', help: 'Dépôts de garantie encaissés' },
  { id: 'caution_out', label: 'Caution restituée', activite: 'Immobilier', sens: 'Dépense', help: 'Dépôts de garantie rendus' },
];
export const ROLE_BY_ID = Object.fromEntries(ROLES.map((r) => [r.id, r]));
export const rolesFor = (activite, sens) => ROLES.filter((r) => r.activite === activite && (!r.sens || r.sens === sens));
export const roleLabel = (id) => (ROLE_BY_ID[id] ? ROLE_BY_ID[id].label : '');

const norm = (s) => String(s || '').trim().toLowerCase();

// Rôle attribué par défaut à une catégorie CRÉÉE avec ce libellé (même règle que la fonction SQL ck_default_role) — jamais utilisé ensuite :
// une fois la catégorie créée, seul son champ « role » compte, quel que soit son libellé.
export function defaultRole(activite, sens, label, groupe = '') {
  const l = norm(label), g = norm(groupe);
  if (activite === 'Perso') {
    if (sens === 'Dépense') {
      if (['immobilier', 'la bourse', 'entreprise', 'ecommerce'].includes(l)) return 'invest';
      if (/^imp[oô]ts?($|[^a-zà-ÿ])/i.test(l)) return 'impot';
      if (l === 'ajustement de trésorerie') return 'ajustement';
      if (g === 'logement') return 'logement';
      if (['voyages', 'exceptionnel', 'équipement'].includes(g)) return 'exceptionnel';
    } else if (sens === 'Revenu') {
      if (l === 'ajustement de trésorerie') return 'ajustement';
      if (['salaire & primes', 'salaire', 'revenu entreprise'].includes(l)) return 'rev_travail';
      if (['revenu immobilier', 'loyer perçu'].includes(l) || /^distribution($|[^a-zà-ÿ])/.test(l)) return 'rev_immo';   // « Distribution <projet> » : retrait d'un projet immobilier
      if (['revenu boursier', 'dividendes'].includes(l)) return 'rev_bourse';
      if (l === 'football') return 'rev_football';
      if (['e-commerce', 'ecommerce'].includes(l)) return 'rev_ecommerce';
    }
  } else if (activite === 'Immobilier') {
    const K = { 'Revenu|loyer': 'loyer', 'Revenu|charges refacturées': 'charges_refact', 'Dépense|eau & électricité': 'eau_elec', 'Revenu|prêt reçu': 'pret', 'Dépense|remboursement prêt': 'remb_pret',
      'Revenu|apport en capital': 'apport', 'Dépense|distribution aux associés': 'distribution', 'Revenu|caution reçue': 'caution_in', 'Dépense|restitution caution': 'caution_out' };
    return K[`${sens}|${l}`] || '';
  }
  return '';
}

// Code d'une catégorie de base à partir de son libellé d'origine (même règle que ck_slug / le déclencheur SQL ck_cat_code) : sert à désigner
// les catégories de base PAR CODE (classement automatique des relevés, données de test) sans dépendre de leur libellé actuel.
export const catSlug = (p) => (String(p).toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[àâäáãå]/g, 'a').replace(/[éèêë]/g, 'e').replace(/[íìîï]/g, 'i').replace(/[óòôöõ]/g, 'o').replace(/[úùûü]/g, 'u')
  .replace(/ç/g, 'c').replace(/ñ/g, 'n').replace(/[ÿý]/g, 'y').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')) || 'cat';
export const baseCode = (activite, sens, label) => `${activite === 'Immobilier' ? 'immo' : 'perso'}.${sens === 'Revenu' ? 'rev' : 'dep'}.${catSlug(label)}`;

// Pose t.role (rôle de la catégorie de l'opération) sur les opérations, récurrents et lignes importées, et normalise cat.role ('' = aucun).
// Le lien se fait par CODE ; une ligne ancienne sans code retombe sur (activité, sens, libellé). Appelée par core.buildIndex à chaque reconstruction.
export function annotateRoles(data) {
  const byCode = new Map(), byKey = new Map();
  for (const c of data.categories || []) {
    c.role = c.role || '';
    if (c.code) byCode.set(c.code, c);
    byKey.set(`${c.activite}|${c.sens}|${c.categorie}`, c);
  }
  const lineSens = (t) => t.sens || (t.montant < 0 ? 'Dépense' : 'Revenu');
  for (const k of ['tx', 'recurring', 'import_lignes']) {
    for (const t of data[k] || []) {
      const c = (t.categorieCode && byCode.get(t.categorieCode)) || byKey.get(`${t.activite}|${lineSens(t)}|${t.categorie}`);
      t.role = c ? c.role : undefined;      // undefined = catégorie inconnue (supprimée, ancienne ligne) : roleOf() retombe sur le défaut
    }
  }
  return data;
}

// Rôle d'une opération : celui de sa catégorie ; si la catégorie n'existe plus, le rôle par défaut du libellé (même règle qu'à la création)
export const roleOf = (t) => (t.role !== undefined ? t.role : defaultRole(t.activite, t.sens, t.categorie));
export const isRole = (t, role) => roleOf(t) === role;
