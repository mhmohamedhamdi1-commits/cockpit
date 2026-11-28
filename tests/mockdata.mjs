// Jeu de données de démonstration pour les tests d'interface (aucune base réelle).
//   • Immobilier : si la sauvegarde locale backups/avant-fusion-amal1-*.json existe (privée, ignorée par git), on l'utilise ;
//     sinon un immeuble fictif de 8 lots.
//   • Perso, entreprise, comptes, bourse : données fictives déterministes.
// Format : lignes « base de données » (colonnes snake_case) prêtes à servir par une fausse API Supabase.
import fs from 'node:fs';
import path from 'node:path';

export const UID = '2b2c1079-0000-4000-8000-000000000001';
export const PROJET_IMMO = 'dce766d6-a5f2-48ee-b919-6d283c0babbf';
export const PROJET_ENT = '7a1e0000-0000-4000-8000-0000000000e1';
const now = new Date().toISOString();
let seq = 1;
let rnd = 42;
const rand = () => { rnd = (rnd * 1664525 + 1013904223) % 4294967296; return rnd / 4294967296; };
const id = () => crypto.randomUUID();
const row = (o) => ({ id: id(), seq: seq++, legacy_id: null, version: 1, created_at: now, updated_at: now, deleted_at: null, ...o, user_id: UID });
const pad = (n) => String(n).padStart(2, '0');
const today = new Date();
const ym = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const addM = (k, n) => { const y = +k.slice(0, 4), m = +k.slice(5, 7) - 1 + n; return `${y + Math.floor(m / 12)}-${pad(((m % 12) + 12) % 12 + 1)}`; };

const CATS = [
  ['Perso', 'Dépense', 'Logement', 'Courant', ['🏠|Loyer', '💡|Charges']], ['Perso', 'Dépense', 'Alimentation', 'Courant', ['🛒|Courses', '🍴|Restaurant']],
  ['Perso', 'Dépense', 'Mobilité', 'Courant', ['⛽|Carburant', '🚇|Transports en Commun']], ['Perso', 'Dépense', 'Shopping & Loisirs', 'Courant', ['🎬|Loisirs & Divertissements', '👕|Vêtements']],
  ['Perso', 'Dépense', 'Télécoms & abonnements', 'Courant', ['📱|Mobile', '💻|Abonnements Numériques']], ['Perso', 'Dépense', 'Impôts & frais admin', 'Courant', ['🏛️|Impôts', '🏛️|Impôt sur le revenu', '🏦|Frais Bancaires']],
  ['Perso', 'Dépense', 'Investissements', 'Investissement', ['📈|La bourse']], ['Perso', 'Dépense', 'Autres', 'Courant', ['❓|Autres', '🔁|Virement émis']],
  ['Perso', 'Revenu', 'Revenus', 'Courant', ['💶|Salaire & primes', '📈|Revenu boursier', '🏢|Dividendes', '🔁|Virement reçu', '➕|Autres']],
  ['Entreprise', 'Revenu', 'Revenus', 'Courant', ['🧾|Prestations']], ['Entreprise', 'Revenu', 'Financement', 'Financement', ['🧾|TVA collectée', '💰|Apport en compte courant']],
  ['Entreprise', 'Dépense', 'Charges', 'Courant', ['🏛️|Cotisations URSSAF', '🏛️|CFE & taxes', '💻|Logiciels & abonnements', '📒|Comptable & banque', '🚆|Déplacements pro', '➖|Autres frais pro']],
  ['Entreprise', 'Dépense', 'Financement', 'Financement', ['🧾|TVA reversée', '💸|Dividendes versés']],
  ['Immobilier', 'Revenu', 'Revenus', 'Courant', ['🏠|Loyer', '💡|Charges refacturées']], ['Immobilier', 'Revenu', 'Financement', 'Financement', ['💰|Apport en capital', '🤝|Prêt reçu', '🔑|Caution reçue']],
  ['Immobilier', 'Revenu', 'Investissement', 'Investissement', ['🔁|Remboursement travaux']],
  ['Immobilier', 'Dépense', 'Exploitation', 'Courant', ['💡|Eau & électricité', '🧹|Ménage', '🔧|Entretien & bricolage', '🧑‍💼|Agence & commissions', '🧾|Taxes', '🏦|Frais bancaires', '🚗|Déplacements', '📄|Administratif']],
  ['Immobilier', 'Dépense', 'Investissement', 'Investissement', ['🧱|Travaux', '🏢|Acquisition']],
  ['Immobilier', 'Dépense', 'Financement', 'Financement', ['🤝|Remboursement prêt', '🔑|Restitution caution', '💸|Distribution aux associés']],
];
const PARAMS = { nom: 'Mohamed', taux_mad_eur: '0.0913', taux_auto: 'Oui', part_immo: '0.67', micro_debut: '2027-01-01', seuil_micro: '83600', seuil_tva: '37500', seuil_tva_maj: '41250', taux_cotis: '0.256', taux_cfp: '0.002', taux_provision: '0.4' };

export function loadBackupImmo() {
  const dir = path.resolve(new URL('../backups', import.meta.url).pathname);
  try {
    const f = fs.readdirSync(dir).filter((x) => x.startsWith('avant-fusion-amal1')).sort().pop();
    if (!f) return null;
    return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))[0].b;
  } catch { return null; }
}

export function buildMockDb({ withBackup = true } = {}) {
  seq = 1; rnd = 42;
  const db = {};
  const back = withBackup ? loadBackupImmo() : null;
  // ---- immobilier
  db.projets = [row({ id: PROJET_IMMO, nom: 'Amal 1', type: 'Immobilier', part: 0.67, devise: 'MAD', note: 'Immeuble — 8 appartements', meta: {} }),
    row({ id: PROJET_ENT, nom: 'Micro-entreprise', type: 'Entreprise', part: 1, devise: 'EUR', note: '', meta: { forme: 'micro_bnc', date_debut: '2027-01-01' } })];
  if (back) {
    db.lots = back.lots.filter((l) => !l.deleted_at).map((l) => row({ ...l, id: l.id, projet_id: PROJET_IMMO }));
    db.tenants = back.tenants.filter((t) => !t.deleted_at).map((t) => row({ ...t, projet_id: PROJET_IMMO }));
    db.tx = back.tx_immo.filter((t) => !t.deleted_at).map((t) => row({ ...t, projet_id: PROJET_IMMO }));
  } else {
    const names = ['00. RDC Appart', '11. 1er étage (Côté Rue)', '12. 1er étage (côté intérieur)', '21. 2eme étage (Côté Rue)', '22. 2eme étage (côté intérieur)', '31. 3eme étage (Côté Rue)', '32. 3eme étage (côté intérieur)', '41. 4eme étage'];
    db.lots = names.map((nom) => row({ code: nom.slice(0, 2), nom, loyer: 1900, projet_id: PROJET_IMMO }));
    db.tenants = names.map((lot, i) => row({ lot, nom: `Locataire ${i + 1}`, loyer: 1900, charges: 150, entree: '2024-06-01', sortie: null, caution: 1900, contact: i % 2 ? '+212620117815' : '', metier: '', note: '', projet_id: PROJET_IMMO }));
    db.tx = [];
    for (let m = '2024-06'; m <= ym(today); m = addM(m, 1)) {
      for (const [i, t] of db.tenants.entries()) {
        if (m === addM(ym(today), -1) && i === 0) continue;   // un loyer impayé
        db.tx.push(row({ date: `${m}-05`, activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyer', detail: '', libelle: `Loyer ${m} — ${t.nom}`, montant: 1900, devise: 'MAD', taux: 0.0913, montant_eur: 173.47, nature: 'Courant', tiers: t.nom, lot: t.lot, periode: m, ref: '', note: '', projet_id: PROJET_IMMO }));
      }
      db.tx.push(row({ date: `${m}-12`, activite: 'Immobilier', sens: 'Dépense', categorie: 'Eau & électricité', detail: '', libelle: 'Facture électricité', montant: 2400, devise: 'MAD', taux: 0.0913, montant_eur: 219.12, nature: 'Courant', tiers: '', lot: '', periode: m, ref: '', note: '', projet_id: PROJET_IMMO }));
    }
    db.tx.push(row({ date: '2024-04-24', activite: 'Immobilier', sens: 'Revenu', categorie: 'Apport en capital', libelle: 'Mohamed Capital', montant: 970000, devise: 'MAD', taux: 0.0913, montant_eur: 88561, nature: 'Financement', tiers: 'Mohamed', projet_id: PROJET_IMMO }),
      row({ date: '2024-04-24', activite: 'Immobilier', sens: 'Revenu', categorie: 'Apport en capital', libelle: 'Fatima Capital', montant: 480000, devise: 'MAD', taux: 0.0913, montant_eur: 43824, nature: 'Financement', tiers: 'Fatima', projet_id: PROJET_IMMO }),
      row({ date: '2024-05-02', activite: 'Immobilier', sens: 'Dépense', categorie: 'Acquisition', libelle: 'Achat immeuble', montant: 1300000, devise: 'MAD', taux: 0.0913, montant_eur: 118690, nature: 'Investissement', projet_id: PROJET_IMMO }));
  }
  const defaults = { detail: '', libelle: '', devise: 'EUR', taux: 1, nature: 'Courant', tiers: '', lot: '', periode: '', ref: '', note: '', projet_id: null };
  db.tx = db.tx.map((t) => ({ ...defaults, ...t, periode: t.periode || t.date.slice(0, 7) }));
  // ---- perso : 22 mois de vie courante
  const start = '2025-01', end = ym(today);
  for (let m = start; m <= end; m = addM(m, 1)) {
    const add = (o) => db.tx.push(row({ ...defaults, activite: 'Perso', devise: 'EUR', taux: 1, periode: m, ...o, montant_eur: o.montant }));
    add({ date: `${m}-27`, sens: 'Revenu', categorie: 'Salaire & primes', libelle: 'Salaire LVMH', montant: 4700 });
    add({ date: `${m}-03`, sens: 'Dépense', categorie: 'Loyer', libelle: 'Loyer appartement', montant: 1150 });
    add({ date: `${m}-05`, sens: 'Dépense', categorie: 'Mobile', libelle: 'Forfait mobile', montant: 19.99 });
    for (let k = 0; k < 6; k++) add({ date: `${m}-${pad(2 + k * 4)}`, sens: 'Dépense', categorie: 'Courses', libelle: ['Lidl', 'Carrefour', 'Monoprix'][k % 3], montant: Math.round((45 + rand() * 60) * 100) / 100 });
    for (let k = 0; k < 3; k++) add({ date: `${m}-${pad(6 + k * 8)}`, sens: 'Dépense', categorie: 'Restaurant', libelle: ['Restaurant', 'Brasserie', 'Sushi'][k], montant: Math.round((22 + rand() * 40) * 100) / 100 });
    add({ date: `${m}-15`, sens: 'Dépense', categorie: 'Carburant', libelle: 'Total', montant: Math.round((55 + rand() * 25) * 100) / 100 });
    if (m.endsWith('-12') || m.endsWith('-07')) add({ date: `${m}-20`, sens: 'Dépense', categorie: 'Voyages', libelle: 'Billets', montant: 420 });
    if (+m.slice(5) % 3 === 0) add({ date: `${m}-10`, sens: 'Dépense', categorie: 'La bourse', libelle: 'Virement courtier', montant: 500, nature: 'Investissement' });
  }
  // ---- entreprise (commence en 2027) : clients et factures planifiées
  db.clients = [row({ nom: 'Talan (Givenchy)', devise: 'EUR', tjm: 650, tva: 0.2, micro: 'Oui', note: '', projet_id: PROJET_ENT }), row({ nom: 'Client B', devise: 'EUR', tjm: 580, tva: 0.2, micro: 'Oui', note: '', projet_id: PROJET_ENT })];
  db.invoices = [];
  for (let k = 0; k < 6; k++) db.invoices.push(row({ numero: `F-2027-${pad(k + 1).padStart(3, '0')}`, client: 'Talan (Givenchy)', periode: addM('2027-01', k), jours: 20, tjm: 650, devise: 'EUR', ht: 13000, tva: 0.2, ttc: 15600, emission: null, statut: 'Planifiée', paiement: null, note: '', projet_id: PROJET_ENT, ref_ext: '', echeance: null }));
  db.recurring = []; db.categories = []; db.params = [];
  for (const [a, s, g, n, items] of CATS) for (const it of items) { const [icone, categorie] = it.split('|'); db.categories.push(row({ activite: a, sens: s, groupe: g, nature: n, icone, categorie })); }
  for (const [cle, valeur] of Object.entries(PARAMS)) db.params.push(row({ cle, valeur, libelle: '' }));
  db.accounts = [row({ nom: 'Compte principal', devise: 'EUR', dispo: 'Oui', ordre: 1 }), row({ nom: 'Livret A', devise: 'EUR', dispo: 'Oui', ordre: 2 }), row({ nom: 'Compte Maroc', devise: 'MAD', dispo: 'Non', ordre: 3 })];
  db.snapshots = [];
  for (let k = 5; k >= 0; k--) { const m = addM(ym(today), -k); db.snapshots.push(row({ date: `${m}-28`, compte: 'Compte principal', solde: 2800 + k * 150, devise: 'EUR', solde_eur: 2800 + k * 150 }), row({ date: `${m}-28`, compte: 'Livret A', solde: 9000 - k * 400, devise: 'EUR', solde_eur: 9000 - k * 400 }), row({ date: `${m}-28`, compte: 'Compte Maroc', solde: 52000 + k * 900, devise: 'MAD', solde_eur: Math.round((52000 + k * 900) * 0.0913) })); }
  db.rappels = [row({ titre: 'Déclaration de revenus', categorie: 'Fiscal', frequence: 'Annuel', date: '2027-05-20', avance: 7, actif: 'Oui', note: '' })];
  db.ordres = [
    row({ date: '2025-02-10', symbole: 'CW8.PA', nom: 'Amundi MSCI World', type: 'ETF', compte: 'PEA', sens: 'Achat', quantite: 10, prix: 480, frais: 2, devise: 'EUR', note: '', secteur: '' }),
    row({ date: '2025-09-15', symbole: 'AIR.PA', nom: 'Airbus SE', type: 'Action', compte: 'CTO', sens: 'Achat', quantite: 5, prix: 170, frais: 1, devise: 'EUR', note: '', secteur: 'Industrie' }),
    row({ date: '2026-03-01', symbole: 'GOOGL', nom: 'Alphabet Inc.', type: 'Action', compte: 'CTO', sens: 'Achat', quantite: 12, prix: 210, frais: 1, devise: 'USD', note: '', secteur: 'Technologie' }),
    row({ date: '2026-06-01', symbole: 'ANTHROPIC', nom: 'Anthropic, PBC', type: 'Action', compte: 'CTO', sens: 'Achat', quantite: 1, prix: 900, frais: 0, devise: 'EUR', note: '', secteur: 'Technologie' }),
  ];
  db.import_lignes = []; db.objectifs = []; db.fiscal = []; db.declarations = [];
  db.actus = demoActus(); db.marches = demoMarches();
  return db;
}

export const MOCK_QUOTES = [
  { symbole: 'CW8.PA', nom: 'Amundi MSCI World', prix: 552.4, veille: 548, devise: 'EUR', place: 'Paris', secteur: '' },
  { symbole: 'AIR.PA', nom: 'Airbus SE', prix: 194.36, veille: 192.1, devise: 'EUR', place: 'Paris', secteur: 'Industrie' },
  { symbole: 'GOOGL', nom: 'Alphabet Inc.', prix: 310.2, veille: 305.0, devise: 'USD', place: 'NASDAQ', secteur: 'Technologie' },
];

// Actualités et marchés fictifs (briefing du matin) : publiés dans les dernières heures
export function demoActus() {
  const at = (h) => new Date(Date.now() - h * 36e5).toISOString();
  const A = (source, categorie, titre, h, resume = '') => ({ id: Math.floor(Math.random() * 1e9), source, categorie, titre, lien: `https://exemple.fr/${categorie}/${titre.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)}`, resume, publie: at(h), fetched_at: at(0.5) });
  return [
    A('Le Monde', 'politique', 'Budget 2027 : le Sénat adopte la loi de finances après une nuit de débats', 1.5),
    A('franceinfo', 'politique', 'Municipales : les candidats dévoilent leurs premières têtes de liste', 2.5),
    A('Le Figaro', 'politique', 'Union européenne : accord sur le prochain cadre budgétaire pluriannuel', 5),
    A('RMC Sport', 'sport', 'Ligue 1 : le PSG s’impose à Lorient et conforte sa place de leader', 1),
    A('Le Figaro', 'sport', 'Équipe de France : la liste des Bleus pour la prochaine trêve internationale', 4),
    A('RMC Sport', 'sport', 'Formule 1 : une dernière course décisive à Abu Dhabi', 6),
    A('Le Figaro', 'finance', 'Alphabet dépasse les attentes grâce au cloud et à l’intelligence artificielle', 3),
    A('BFM Business', 'finance', 'LVMH : le secteur du luxe attend un rebond en Chine au quatrième trimestre', 2),
    A('Le Monde', 'finance', 'La Bourse de Paris termine la semaine en hausse, portée par les valeurs bancaires', 8),
    A('Le Figaro', 'immobilier', 'Crédit immobilier : les taux repartent à la baisse en novembre', 7),
    A('Le Revenu', 'fiscalite', 'Impôt sur le revenu 2027 : ce que change le barème indexé de 2,1 %', 9),
    A('franceinfo', 'fiscalite', 'Micro-entrepreneurs : ce qui change pour les cotisations URSSAF en janvier', 11),
    A('LesEco.ma', 'maroc', 'Immobilier : les prix à Casablanca repartent à la hausse', 3.5),
    A('Hespress FR', 'maroc', 'Dirham : Bank Al-Maghrib maintient son taux directeur', 6),
    A('TelQuel', 'maroc', 'Marrakech : le chantier du nouveau stade avance', 20),
    A('Numerama', 'tech', 'Intelligence artificielle : Anthropic dévoile une nouvelle version de Claude', 2),
    A('Le Monde', 'tech', 'Cybersécurité : une faille majeure corrigée dans les navigateurs', 10),
  ];
}
export function demoMarches() {
  const maj = new Date().toISOString();
  return [{ code: '^FCHI', label: 'CAC 40', prix: 8156.09, veille: 8044.84, devise: 'EUR', maj }, { code: '^GSPC', label: 'S&P 500', prix: 7100.2, veille: 7150.5, devise: 'USD', maj },
    { code: '^IXIC', label: 'Nasdaq', prix: 24129.5, veille: 23879.2, devise: 'USD', maj }, { code: 'EURMAD=X', label: 'EUR/MAD', prix: 10.961, veille: 10.9, devise: 'MAD', maj }, { code: 'EURUSD=X', label: 'EUR/USD', prix: 1.0939, veille: 1.0972, devise: 'USD', maj }];
}

// Recommandations : consensus d'analystes, idées et IPO fictifs (fonction « bourse », actions analysts / ideas / ipos)
const an = (symbole, nom, prix, cible, n, m, haut52, extra = {}) => ({ symbole, nom, devise: extra.devise || 'EUR', place: '', prix, cible, cibleHaute: cible * 1.2, cibleBasse: cible * 0.8, nbAnalystes: n, reco: m <= 2 ? 'buy' : m <= 3 ? 'hold' : 'sell', recoMoyenne: m,
  tendance: { achatFort: 3, achat: 10, conserver: 5, vente: 1, venteForte: 0 }, haut52, bas52: prix * 0.8, per: 22, rendementDiv: 0.015, marge: extra.marge ?? 0.12, croissanceCA: extra.croissanceCA ?? 0.06, secteur: extra.secteur || 'Industrials' });
export const MOCK_ANALYSTS = [
  an('AIR.PA', 'Airbus SE', 194.36, 215, 24, 1.9, 200),
  an('GOOGL', 'Alphabet Inc.', 310.2, 330, 50, 1.6, 320, { devise: 'USD', secteur: 'Communication Services' }),
  an('MC.PA', 'LVMH Moët Hennessy Louis Vuitton', 400.95, 487.5, 27, 2.0, 560, { secteur: 'Consumer Cyclical' }),
  an('NKE', 'Nike, Inc.', 62, 82, 33, 2.1, 98, { devise: 'USD', secteur: 'Consumer Cyclical' }),
  an('ASML.AS', 'ASML Holding', 640, 820, 30, 1.7, 700, { secteur: 'Technology' }),
  an('TEP.PA', 'Teleperformance', 70, 60, 15, 3.6, 120, { secteur: 'Industrials' }),
  an('KER.PA', 'Kering', 180, 200, 22, 2.9, 260, { secteur: 'Consumer Cyclical' }),
];
export const MOCK_IPOS = { maj: new Date().toISOString(), source: 'Nasdaq (calendrier des IPO, Nasdaq + NYSE)',
  recentes: [{ symbole: 'ANT', nom: 'Anthropic, PBC', place: 'NASDAQ Global Select', prixIntro: 83, montant: 81.34e9, date: '2026-11-19', prix: 101, perf: 101 / 83 - 1 }, { symbole: 'TINY', nom: 'Tiny Bio Inc.', place: 'NASDAQ Capital', prixIntro: 4, montant: 8e6, date: '2026-11-10', prix: 2.5, perf: -0.375 }],
  aVenir: [{ symbole: 'NEWC', nom: 'NewCo Robotics', place: 'NYSE', fourchette: '18.00-20.00', montant: 450e6, date: '2026-12-04' }], deposees: [] };
