// Gestion locative (pur, sans DOM) : échéances, statuts, soldes, relances, révisions, régularisation des charges.
// Une « location » (bail) = une ligne de la table tenants (lot, locataire, loyer, charges, entrée, sortie, caution,
// + type, périodicité, jour de paiement, lignes supplémentaires, révision, statut). Les paiements sont des opérations
// Immobilier (rôle « loyer » pour le loyer, « charges_refact » pour charges et lignes) : compatibles avec rentCell.
// Partagé par l'application et par la fonction serveur de notifications.
import { rentCell, loyerAt } from './core.js';
import { roleOf } from './roles.js';
import { addMonths, monthEnd, monthStart, daysBetween } from './util.js';

const toMad = (ctx, t) => (t.devise === 'MAD' ? t.montant : t.montantEur / ctx.P.taux);
const sum = (a, f = (x) => x) => a.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const r2 = (x) => Math.round(x * 100) / 100;

export const STATUTS = { paye: 'Payé', partiel: 'Partiel', retard: 'En retard', attente: 'En attente', avenir: 'À venir', perdu: 'Perdu', vacant: 'Vacant' };
export const LEASE_TYPES = ['Habitation', 'Meublé', 'Commercial', 'Bureau', 'Parking', 'Autre'];

/** Lignes supplémentaires d'une location (eau, électricité forfaitaire, ménage…) : [{ libelle, montant }]. */
export const extrasOf = (ten) => (Array.isArray(ten?.lignes) ? ten.lignes.filter((l) => l && Number(l.montant) > 0).map((l) => ({ libelle: String(l.libelle || 'Charge'), montant: Number(l.montant) })) : []);
export const isActive = (ten, date) => (!ten.entree || ten.entree <= date) && (!ten.sortie || ten.sortie >= date) && ten.statut !== 'archivee';
export const leaseStatus = (ten, today) => (ten.statut === 'archivee' ? 'archivee' : ten.sortie && ten.sortie < today ? 'terminee' : ten.entree && ten.entree > today ? 'future' : 'active');

/** Jour du mois au-delà duquel une échéance du mois courant est en retard. */
export const lateDay = (ctx, ten) => Math.max(1, Math.round(Number(ten?.jourPaiement) || ctx.P.notifNum('loyer_jour', 5)));

function chargesPaid(ctx, ten, month) {
  return sum(ctx.data.tx.filter((t) => t.activite === 'Immobilier' && t.sens === 'Revenu' && roleOf(t) === 'charges_refact' && (t.periode || t.date.slice(0, 7)) === month
    && (t.lot === ten.lot || (!t.lot && t.tiers === ten.nom))), (t) => toMad(ctx, t));
}

/** Échéance d'une location pour un mois : montants dus, payés, statut, document à émettre. */
export function echeance(ctx, ten, month) {
  const c = rentCell(ctx, ten.lot, month);
  const mine = c.tenant && c.tenant.id === ten.id;
  const loyerDu = mine ? c.expected : 0, loyerPaye = mine ? c.paid : 0;
  const a = monthStart(month), b = monthEnd(month);
  const present = (!ten.entree || ten.entree <= b) && (!ten.sortie || ten.sortie >= a);
  const extras = present ? extrasOf(ten) : [];
  const chargesDu = present ? (Number(ten.charges) || 0) + sum(extras, (l) => l.montant) : 0;
  const chargesPaye = present ? chargesPaid(ctx, ten, month) : 0;
  // Charges : FIXES (comprises dans l'échéance, option du bail) ou VARIABLES (eau, électricité réelles : affichées, sans bloquer le statut)
  const fixes = !!(ten.meta && ten.meta.chargesFixes);
  const du = r2(loyerDu + (fixes ? chargesDu : 0)), paye = r2(loyerPaye + (fixes ? chargesPaye : 0)), reste = r2(Math.max(0, du - paye));
  const cur = ctx.today.slice(0, 7), perdu = !!(ten.meta && ten.meta.pertes && ten.meta.pertes[month]);
  let statut;
  if (!present || du === 0) statut = paye > 0 ? 'paye' : 'vacant';
  else if (perdu) statut = 'perdu';
  else if (paye >= du - 0.5) statut = 'paye';
  else if (paye > 0) statut = 'partiel';
  else if (month > cur) statut = 'avenir';
  else if (month < cur || +ctx.today.slice(8, 10) >= lateDay(ctx, ten)) statut = 'retard';
  else statut = 'attente';
  const dueDate = `${month}-${String(Math.min(28, lateDay(ctx, ten))).padStart(2, '0')}`;
  const joursRetard = ['retard', 'partiel'].includes(statut) && ctx.today > dueDate ? daysBetween(dueDate, ctx.today) : 0;
  return { ten, month, chargesFixes: fixes, loyerDu: r2(loyerDu), loyer: loyerAt(ten, month), chargesDu: r2(chargesDu), charges: Number(ten.charges) || 0, extras, du, loyerPaye: r2(loyerPaye), chargesPaye: r2(chargesPaye), paye, reste,
    statut, dueDate, joursRetard, doc: statut === 'paye' ? 'quittance' : paye > 0 ? 'recu' : 'avis', txs: mine ? c.txs : [] };
}

/** Échéances de toutes les locations d'un ensemble, pour un mois. */
export function echeancesDuMois(ctx, tenants, month) {
  return tenants.filter((t) => t.statut !== 'archivee').map((t) => echeance(ctx, t, month)).filter((e) => e.statut !== 'vacant' || e.paye > 0);
}

/** Solde d'une location depuis son début (négatif = le locataire doit de l'argent). Les échéances « perdues » sont exclues. */
export function solde(ctx, ten, upTo = ctx.today.slice(0, 7)) {
  if (!ten.entree) return 0;
  let m = ten.entree.slice(0, 7), s = 0, n = 0;
  const end = ten.sortie && ten.sortie.slice(0, 7) < upTo ? ten.sortie.slice(0, 7) : upTo;
  while (m <= end && n++ < 600) { const e = echeance(ctx, ten, m); if (e.statut !== 'perdu') s += e.paye - e.du; m = addMonths(m, 1); }
  return r2(s);
}

/** Impayés d'une location (mois en retard ou partiels, du plus ancien au plus récent), sur `months` mois. */
export function impayes(ctx, ten, months = 12) {
  const cur = ctx.today.slice(0, 7), out = [];
  for (let i = months - 1; i >= 0; i--) { const e = echeance(ctx, ten, addMonths(cur, -i)); if (['retard', 'partiel'].includes(e.statut) && e.reste > 0) out.push(e); }
  return out;
}

/** Niveau de relance selon les jours de retard : 1 rappel amiable, 2 relance, 3 mise en demeure. */
export const relanceLevel = (jours) => (jours >= 30 ? 3 : jours >= 15 ? 2 : 1);
export const RELANCE_LABELS = { 1: 'Rappel amiable', 2: 'Relance', 3: 'Mise en demeure' };

/** Prochaine révision prévue d'une location (revision = { taux, mois }) : { date, due } ou null. */
export function revisionDue(ten, today) {
  const rv = ten.revision || {};
  const mois = Number(rv.mois) || 0;
  if (!mois || !ten.entree) return null;
  const revs = (ten.meta && ten.meta.revisions) || [];
  const last = revs.length ? [...revs].sort((a, b) => (a.date < b.date ? 1 : -1))[0].date : ten.entree;
  const next = `${addMonths(last.slice(0, 7), mois)}-${last.slice(8, 10)}`;
  return { date: next, due: next <= today, bientot: !(next <= today) && daysBetween(today, next) <= 30, taux: Number(rv.taux) || 0 };
}

/** Révision : nouveau loyer (arrondi à 10 MAD) et mise à jour de la location (historique conservé). */
export function applyRevision(ten, { taux, date, nouveau = null }) {
  const avant = loyerAt(ten, date.slice(0, 7));
  const apres = nouveau != null ? Number(nouveau) : Math.round((avant * (1 + Number(taux) / 100)) / 10) * 10;
  const revisions = [...((ten.meta && ten.meta.revisions) || []), { date, avant, apres, taux: Number(taux) || null }];
  const futur = date > new Date().toISOString().slice(0, 10);
  return { avant, apres, ten: { ...ten, loyer: futur ? ten.loyer : apres, meta: { ...(ten.meta || {}), revisions } } };
}

/** Fin de location : dernier mois au prorata (calculé par rentCell), caution à rendre moins retenues. */
export function endLease(ten, { date, retenue = 0 }) {
  return { ten: { ...ten, sortie: date, statut: 'terminee' }, caution: Math.max(0, (Number(ten.caution) || 0) - (Number(retenue) || 0)) };
}

/**
 * Régularisation des charges sur [from, to] (mois AAAA-MM) pour un projet : provisions encaissées (charges refacturées)
 * comparées aux dépenses récupérables (catégories choisies), réparties au prorata des mois d'occupation de chaque location.
 */
export function regularisation(ctx, { tenants, from, to, codes = [], projetId = null }) {
  const inP = (t) => (t.periode || t.date.slice(0, 7)) >= from && (t.periode || t.date.slice(0, 7)) <= to && (!projetId || t.projetId === projetId);
  const dep = ctx.data.tx.filter((t) => t.activite === 'Immobilier' && t.sens === 'Dépense' && inP(t) && (codes.includes(t.categorieCode) || codes.includes(t.categorie)));
  const total = r2(sum(dep, (t) => toMad(ctx, t)));
  const occ = tenants.map((ten) => { let m = from, k = 0, n = 0; while (m <= to && n++ < 240) { if ((!ten.entree || ten.entree <= monthEnd(m)) && (!ten.sortie || ten.sortie >= monthStart(m))) k++; m = addMonths(m, 1); } return { ten, mois: k }; }).filter((x) => x.mois > 0);
  const totMois = sum(occ, (x) => x.mois) || 1;
  const lignes = occ.map(({ ten, mois }) => {
    const provisions = r2(sum(ctx.data.tx.filter((t) => t.activite === 'Immobilier' && t.sens === 'Revenu' && roleOf(t) === 'charges_refact' && inP(t) && (t.lot === ten.lot || t.tiers === ten.nom)), (t) => toMad(ctx, t)));
    const quotePart = r2(total * mois / totMois);
    return { ten, mois, provisions, quotePart, solde: r2(quotePart - provisions) };   // > 0 : complément dû par le locataire ; < 0 : trop-perçu à rembourser
  });
  return { from, to, total, depenses: dep, lignes };
}

/** Taux d'occupation du mois : lots occupés / lots. */
export function occupationDuMois(ctx, lots, month) {
  const occ = lots.filter((l) => { const c = rentCell(ctx, l.nom, month); return c.tenant; }).length;
  return { occupes: occ, total: lots.length, taux: lots.length ? occ / lots.length : null };
}
