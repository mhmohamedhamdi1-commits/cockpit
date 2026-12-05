// Description unique des tables : sert à l'adaptateur base <-> interface, à l'export / import Excel
// et au script de migration. k = clé côté interface, db = colonne en base (si différente),
// x = en-tête Excel, t = type (date | money | rate | int | text), w = largeur de colonne Excel.

export const TABLES = [
  { key: 'projets', entity: 'projet', sheet: 'Projets', tbl: 'tblProjets', id: true, cols: [
    { k: 'nom', x: 'Projet', w: 28 }, { k: 'type', x: 'Type', w: 14 }, { k: 'part', x: 'Ma part', t: 'rate', w: 10 },
    { k: 'devise', x: 'Devise', w: 8 }, { k: 'note', x: 'Note', w: 40 }, { k: 'meta', x: 'Paramètres (JSON)', t: 'json', w: 40 }] },
  { key: 'tx', entity: 'tx', sheet: 'Transactions', tbl: 'tblTransactions', id: true, cols: [
    { k: 'date', x: 'Date', t: 'date', w: 12 }, { k: 'activite', x: 'Activité', w: 12 }, { k: 'sens', x: 'Sens', w: 9 },
    { k: 'categorie', x: 'Catégorie', w: 24 }, { k: 'categorieCode', db: 'categorie_code', x: 'Code catégorie', w: 22 }, { k: 'detail', x: 'Détail', w: 18 }, { k: 'libelle', x: 'Libellé', w: 34 },
    { k: 'montant', x: 'Montant', t: 'money', w: 13 }, { k: 'devise', x: 'Devise', w: 8 }, { k: 'taux', x: 'Taux vers EUR', t: 'rate', w: 13 },
    { k: 'montantEur', db: 'montant_eur', x: 'Montant EUR', t: 'money', w: 13 }, { k: 'nature', x: 'Nature', w: 14 },
    { k: 'tiers', x: 'Tiers', w: 22 }, { k: 'lot', x: 'Lot', w: 28 }, { k: 'periode', x: 'Période', w: 10 },
    { k: 'ref', x: 'Réf', w: 14 }, { k: 'note', x: 'Note', w: 30 }, { k: 'projetId', db: 'projet_id', x: 'Projet (ID)', t: 'uuid', w: 38 }] },
  { key: 'categories', entity: 'category', sheet: 'Catégories', tbl: 'tblCategories', id: false, cols: [
    { k: 'activite', x: 'Activité', w: 12 }, { k: 'sens', x: 'Sens', w: 9 }, { k: 'categorie', x: 'Catégorie', w: 28 },
    { k: 'groupe', x: 'Groupe', w: 26 }, { k: 'nature', x: 'Nature par défaut', w: 18 }, { k: 'icone', x: 'Icône', w: 8 }, { k: 'code', x: 'Code', w: 22 }, { k: 'role', x: 'Rôle', w: 16 }] },
  { key: 'lots', entity: 'lot', sheet: 'Lots', tbl: 'tblLots', id: true, cols: [
    { k: 'code', x: 'Code', w: 8 }, { k: 'nom', x: 'Nom du lot', w: 32 }, { k: 'loyer', x: 'Loyer de référence (MAD)', t: 'money', w: 24 }, { k: 'projetId', db: 'projet_id', x: 'Projet (ID)', t: 'uuid', w: 38 }] },
  { key: 'tenants', entity: 'tenant', sheet: 'Locataires', tbl: 'tblLocataires', id: true, cols: [
    { k: 'lot', x: 'Lot', w: 30 }, { k: 'nom', x: 'Locataire', w: 26 }, { k: 'loyer', x: 'Loyer (MAD)', t: 'money', w: 12 },
    { k: 'charges', x: 'Charges forfait (MAD)', t: 'money', w: 20 }, { k: 'entree', x: 'Date entrée', t: 'date', w: 13 },
    { k: 'sortie', x: 'Date sortie', t: 'date', w: 13 }, { k: 'caution', x: 'Caution (MAD)', t: 'money', w: 14 },
    { k: 'contact', x: 'Contact', w: 18 }, { k: 'metier', x: 'Métier', w: 24 }, { k: 'note', x: 'Note', w: 40 }, { k: 'projetId', db: 'projet_id', x: 'Projet (ID)', t: 'uuid', w: 38 },
    { k: 'email', x: 'E-mail', w: 26 }, { k: 'type', x: 'Type de location', w: 16 }, { k: 'periodicite', x: 'Périodicité', w: 12 }, { k: 'jourPaiement', db: 'jour_paiement', x: 'Jour de paiement', t: 'int', w: 14 },
    { k: 'lignes', x: 'Autres montants (JSON)', t: 'json', w: 30 }, { k: 'revision', x: 'Révision (JSON)', t: 'json', w: 24 }, { k: 'statut', x: 'Statut', w: 10 }, { k: 'meta', x: 'Compléments (JSON)', t: 'json', w: 30 }] },
  { key: 'recurring', entity: 'recurring', sheet: 'Récurrents', tbl: 'tblRecurrents', id: true, cols: [
    { k: 'libelle', x: 'Libellé', w: 30 }, { k: 'activite', x: 'Activité', w: 12 }, { k: 'sens', x: 'Sens', w: 9 },
    { k: 'categorie', x: 'Catégorie', w: 24 }, { k: 'categorieCode', db: 'categorie_code', x: 'Code catégorie', w: 22 }, { k: 'montant', x: 'Montant', t: 'money', w: 12 }, { k: 'devise', x: 'Devise', w: 8 },
    { k: 'jour', x: 'Jour du mois', t: 'int', w: 12 }, { k: 'debut', x: 'Début', t: 'date', w: 12 }, { k: 'fin', x: 'Fin', t: 'date', w: 12 },
    { k: 'actif', x: 'Actif (Oui/Non)', w: 14 }, { k: 'nature', x: 'Nature', w: 14 }, { k: 'tiers', x: 'Tiers', w: 20 }, { k: 'lot', x: 'Lot', w: 24 }, { k: 'projetId', db: 'projet_id', x: 'Projet (ID)', t: 'uuid', w: 38 }] },
  { key: 'accounts', entity: 'account', sheet: 'Comptes', tbl: 'tblComptes', id: true, cols: [
    { k: 'nom', x: 'Compte', w: 30 }, { k: 'devise', x: 'Devise', w: 8 }, { k: 'dispo', x: 'Disponible (Oui/Non)', w: 20 },
    { k: 'ordre', x: 'Ordre', t: 'int', w: 8 }] },
  { key: 'snapshots', entity: 'snapshot', sheet: 'Relevés', tbl: 'tblReleves', id: true, cols: [
    { k: 'date', x: 'Date', t: 'date', w: 12 }, { k: 'compte', x: 'Compte', w: 30 }, { k: 'solde', x: 'Solde', t: 'money', w: 14 },
    { k: 'devise', x: 'Devise', w: 8 }, { k: 'soldeEur', db: 'solde_eur', x: 'Solde EUR', t: 'money', w: 14 }] },
  { key: 'params', entity: 'param', sheet: 'Paramètres', tbl: 'tblParametres', id: false, cols: [
    { k: 'cle', x: 'Paramètre', w: 22 }, { k: 'valeur', x: 'Valeur', w: 16 }, { k: 'libelle', x: 'Description', w: 60 }] },
  { key: 'ordres', entity: 'ordre', sheet: 'Bourse', tbl: 'tblBourse', id: true, cols: [
    { k: 'date', x: 'Date', t: 'date', w: 12 }, { k: 'symbole', x: 'Symbole', w: 12 }, { k: 'nom', x: 'Titre', w: 30 }, { k: 'type', x: 'Type', w: 10 },
    { k: 'compte', x: 'Compte', w: 12 }, { k: 'sens', x: 'Sens', w: 10 }, { k: 'quantite', x: 'Quantité', t: 'rate', w: 12 },
    { k: 'prix', x: 'Prix unitaire', t: 'rate', w: 14 }, { k: 'frais', x: 'Frais', t: 'money', w: 10 }, { k: 'devise', x: 'Devise', w: 8 }, { k: 'note', x: 'Note', w: 30 }, { k: 'secteur', x: 'Secteur', w: 22 }] },
  { key: 'rappels', entity: 'rappel', sheet: 'Rappels', tbl: 'tblRappels', id: true, cols: [
    { k: 'titre', x: 'Rappel', w: 36 }, { k: 'categorie', x: 'Catégorie', w: 14 }, { k: 'frequence', x: 'Fréquence', w: 13 },
    { k: 'date', x: 'Échéance', t: 'date', w: 13 }, { k: 'avance', x: 'Prévenir (jours avant)', t: 'int', w: 20 },
    { k: 'actif', x: 'Actif (Oui/Non)', w: 14 }, { k: 'note', x: 'Note', w: 40 }] },
  { key: 'import_lignes', entity: 'ligne', sheet: 'Opérations importées', tbl: 'tblImports', id: true, cols: [
    { k: 'date', x: 'Date', t: 'date', w: 12 }, { k: 'libelle', x: 'Libellé', w: 40 }, { k: 'montant', x: 'Montant (signé)', t: 'money', w: 14 },
    { k: 'devise', x: 'Devise', w: 8 }, { k: 'solde', x: 'Solde', t: 'money', w: 14 }, { k: 'typeOp', db: 'type_op', x: 'Type', w: 16 },
    { k: 'source', x: 'Source', w: 12 }, { k: 'compte', x: 'Compte', w: 16 }, { k: 'statut', x: 'Statut', w: 10 }, { k: 'activite', x: 'Activité', w: 12 },
    { k: 'categorie', x: 'Catégorie', w: 24 }, { k: 'categorieCode', db: 'categorie_code', x: 'Code catégorie', w: 22 }, { k: 'detail', x: 'Détail', w: 18 }, { k: 'nature', x: 'Nature', w: 14 },
    { k: 'projetId', db: 'projet_id', x: 'Projet (ID)', t: 'uuid', w: 38 }, { k: 'hash', x: 'Empreinte', w: 30 }, { k: 'txRef', db: 'tx_ref', x: 'Réf. opération', w: 20 }, { k: 'note', x: 'Note', w: 30 }] },
  { key: 'documents', entity: 'document', sheet: 'Documents', tbl: 'tblDocuments', id: true, cols: [
    { k: 'kind', x: 'Type', w: 12 }, { k: 'numero', x: 'Numéro', w: 16 }, { k: 'date', x: 'Date', t: 'date', w: 12 }, { k: 'periode', x: 'Période', w: 10 },
    { k: 'tenant', x: 'Locataire', w: 24 }, { k: 'lot', x: 'Lot', w: 24 }, { k: 'montant', x: 'Montant', t: 'money', w: 12 },
    { k: 'tenantId', db: 'tenant_id', x: 'Location (ID)', t: 'uuid', w: 38 }, { k: 'projetId', db: 'projet_id', x: 'Projet (ID)', t: 'uuid', w: 38 },
    { k: 'payload', x: 'Contenu (JSON)', t: 'json', w: 40 }, { k: 'envois', x: 'Envois (JSON)', t: 'json', w: 30 }] },
];

export const BY_KEY = Object.fromEntries(TABLES.map((t) => [t.key, t]));
export const BY_ENTITY = Object.fromEntries(TABLES.map((t) => [t.entity, t]));
export const dbCol = (c) => c.db || c.k;
export function safeJson(v) { try { const j = JSON.parse(v); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
const isNum = (c) => c.t === 'money' || c.t === 'rate' || c.t === 'int';

// Ligne venant de la base -> objet attendu par l'interface (chaînes vides plutôt que null, nombres en Number)
export function fromDb(def, r) {
  const o = { id: r.id, seq: r.seq, version: r.version, uid: r.user_id };
  for (const c of def.cols) {
    const v = r[dbCol(c)];
    if (c.t === 'json') { o[c.k] = typeof v === 'string' ? safeJson(v) : (v && typeof v === 'object' ? v : {}); continue; }
    o[c.k] = isNum(c) ? (v == null ? 0 : Number(v)) : (v == null ? '' : String(v).slice(0, c.t === 'date' ? 10 : undefined));
  }
  return o;
}

// Objet de l'interface -> ligne pour la base (seules les clés présentes sont transmises)
export function toDb(def, o) {
  const r = {};
  if (o.id) r.id = o.id;
  if (o.version) r.version = o.version;
  for (const c of def.cols) {
    if (!(c.k in o)) continue;
    let v = o[c.k];
    if (c.t === 'json') { r[dbCol(c)] = typeof v === 'string' ? safeJson(v) : (v && typeof v === 'object' ? v : {}); continue; }
    if (isNum(c)) { v = v === '' || v == null ? 0 : Number(String(v).replace(',', '.')); if (!isFinite(v)) v = 0; if (c.t === 'int') v = Math.round(v); }
    else if (c.t === 'date' || c.t === 'uuid') v = v ? String(v).slice(0, c.t === 'date' ? 10 : 36) : null;
    else v = v == null ? '' : String(v);
    r[dbCol(c)] = v;
  }
  return r;
}

export const DEFAULT_PARAMS = [
  ['taux_mad_eur', '0.093', 'Taux de change : 1 MAD = x EUR (sert à convertir les opérations en MAD)'],
  ['part_immo', '0.67', 'Ma part des biens immobiliers suivis, entre 0 et 1'],
  ['nom', '', 'Prénom affiché dans l\'application'],
  ['taux_auto', 'Oui', 'Mettre à jour automatiquement le taux MAD/EUR chaque jour (taux réel du marché)'],
  // Notifications
  ['notif_heure', '8', 'Heure (Paris) du point du matin envoyé sur tes appareils'],
  ['notif_loyers', 'Oui', 'Notifier les loyers en retard et à encaisser'],
  ['notif_loyer_jour', '5', 'Jour du mois à partir duquel un loyer non reçu est considéré en retard'],
  ['notif_projection', 'Oui', 'Prévenir quand les dépenses prévues feront passer le cashflow sous la cible (ou sous zéro)'],
  ['notif_saisie', 'Oui', 'Rappeler de saisir les dépenses / revenus si rien n\'a été saisi récemment (20 h)'],
  ['notif_saisie_jours', '3', 'Nombre de jours sans saisie avant le rappel'],
  ['notif_recurrents', 'Oui', 'Notifier les opérations récurrentes à générer'],
  ['notif_releve', 'Oui', 'Rappeler le relevé de soldes en fin de mois'],
  ['notif_echeances', 'Oui', 'Notifier les échéances (onglet Rappels : impôts, taxe foncière, assurances…)'],
  ['notif_elec', 'Oui', 'Rappeler de payer la facture d\'électricité du 1er au 3 de chaque mois'],
  ['notif_elec_debut', '1', 'Premier jour du mois du rappel d\'électricité'],
  ['notif_elec_fin', '3', 'Dernier jour du mois du rappel d\'électricité'],
  ['notif_imports', 'Oui', 'Rappeler les opérations importées en attente de validation'],
];
