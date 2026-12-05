// Contenu des documents locatifs bilingues (pur) : titres, lignes, textes français + arabe, message d'envoi.
// Le résultat est stocké tel quel dans documents.payload (copie figée) puis dessiné par doc-render.js.
import { monthLong, fmtDate } from './util.js';

export const MOIS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'ماي', 'يونيو', 'يوليوز', 'غشت', 'شتنبر', 'أكتوبر', 'نونبر', 'دجنبر'];
export const DOC_KINDS = {
  avis: { fr: 'AVIS D\'ÉCHÉANCE', ar: 'إشعار بموعد أداء الكراء', court: 'avis d\'échéance', courtAr: 'إشعار بموعد الأداء' },
  recu: { fr: 'REÇU DE PAIEMENT PARTIEL', ar: 'وصل أداء جزئي', court: 'reçu', courtAr: 'وصل أداء جزئي' },
  quittance: { fr: 'QUITTANCE DE LOYER', ar: 'وصل أداء الكراء', court: 'quittance', courtAr: 'وصل أداء الكراء' },
  facture: { fr: 'FACTURE', ar: 'فاتورة', court: 'facture', courtAr: 'فاتورة' },
  relance: { fr: 'RAPPEL DE LOYER', ar: 'تذكير بأداء الكراء', court: 'relance', courtAr: 'تذكير' },
  revision: { fr: 'RÉVISION DU LOYER', ar: 'إشعار بمراجعة مبلغ الكراء', court: 'lettre de révision', courtAr: 'إشعار بالمراجعة' },
  regularisation: { fr: 'RÉGULARISATION DES CHARGES', ar: 'تسوية التكاليف', court: 'régularisation des charges', courtAr: 'تسوية التكاليف' },
};
const RELANCE_TITRES = { 1: ['RAPPEL DE LOYER', 'تذكير بأداء الكراء'], 2: ['RELANCE — LOYER IMPAYÉ', 'تذكير ثان بأداء الكراء'], 3: ['MISE EN DEMEURE', 'إنذار بالأداء'] };
const LIGNE_AR = { loyer: 'الكراء', charges: 'التكاليف', eau: 'الماء', 'électricité': 'الكهرباء', electricite: 'الكهرباء', 'ménage': 'النظافة', menage: 'النظافة', minuterie: 'الإنارة المشتركة', parking: 'موقف السيارات', internet: 'الإنترنت', syndic: 'السنديك' };
const arOf = (fr) => { const k = String(fr || '').toLowerCase().trim(); return LIGNE_AR[k] || Object.entries(LIGNE_AR).find(([x]) => k.includes(x))?.[1] || ''; };
const m2 = (v) => `${Number(v || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;
export const periodeFr = (month) => (month ? monthLong(month) : '');
export const periodeAr = (month) => (month ? `${MOIS_AR[+month.slice(5, 7) - 1]} ${month.slice(0, 4)}` : '');

/**
 * Construit le payload d'un document.
 * kind : avis | recu | quittance | facture | relance | revision | regularisation
 * e : échéance (immo-rent.echeance) ; ten : location ; bailleur : { nom, adresse, tel, email, ville, signature }
 */
export function buildPayload(kind, { e = null, ten, bailleur = {}, projet = '', date, niveau = 1, revision = null, regul = null }) {
  const month = e?.month || regul?.periode || revision?.date?.slice(0, 7) || '';
  const pf = regul ? `${periodeFr(regul.from)} → ${periodeFr(regul.to)}` : periodeFr(month), pa = regul ? `${periodeAr(regul.from)} ← ${periodeAr(regul.to)}` : periodeAr(month);
  const nomB = bailleur.nom || 'Le bailleur', nomL = ten?.nom || '';
  let lignes = [], total = 0, paye = null, reste = 0, texteFr = '', texteAr = '', dueDateLabel = '';
  let [titreFr, titreAr] = [DOC_KINDS[kind].fr, DOC_KINDS[kind].ar];
  if (e && ['avis', 'recu', 'quittance', 'facture', 'relance'].includes(kind)) {
    lignes = [{ fr: `Loyer ${pf}`, ar: `${LIGNE_AR.loyer} ${pa}`, montant: e.loyerDu }];
    total = e.du; paye = e.paye; reste = e.reste;
    if (e.chargesFixes !== false) {   // charges comprises dans l'échéance
      if (e.charges > 0) lignes.push({ fr: 'Charges', ar: LIGNE_AR.charges, montant: e.charges });
      for (const x of e.extras || []) lignes.push({ fr: x.libelle, ar: arOf(x.libelle), montant: x.montant });
    } else if (['quittance', 'recu'].includes(kind) && e.chargesPaye > 0) {   // charges variables réglées avec le loyer
      lignes.push({ fr: 'Charges réglées (eau, électricité)', ar: 'التكاليف المؤداة (الماء والكهرباء)', montant: e.chargesPaye });
      total = e.du + e.chargesPaye; paye = e.paye + e.chargesPaye;
    }
    dueDateLabel = ['avis', 'facture'].includes(kind) && e.dueDate ? fmtDate(e.dueDate) : '';
  }
  if (kind === 'quittance') {
    texteFr = `Je soussigné(e) ${nomB}, bailleur du bien désigné ci-dessus, déclare avoir reçu de ${nomL} la somme de ${m2(paye)} au titre du loyer et des charges pour la période de ${pf}, et lui en donne quittance, sous réserve de tous mes droits.`;
    texteAr = `أنا الموقع أسفله ${nomB}، مكري المحل المذكور أعلاه، أشهد أنني توصلت من السيد(ة) ${nomL} بمبلغ ${m2(paye)} عن واجب الكراء والتكاليف لفترة ${pa}، وأسلمه هذا الوصل إبراء لذمته عن هذه الفترة.`;
  } else if (kind === 'recu') {
    texteFr = `Je soussigné(e) ${nomB} déclare avoir reçu de ${nomL} la somme de ${m2(paye)} en paiement partiel du loyer de ${pf}. Reste à payer : ${m2(reste)}. Ce reçu ne vaut pas quittance.`;
    texteAr = `أشهد أنا ${nomB} أنني توصلت من ${nomL} بمبلغ ${m2(paye)} كأداء جزئي لواجب الكراء عن ${pa}. الباقي للأداء: ${m2(reste)}. هذا الوصل لا يعتبر إبراء نهائيا.`;
  } else if (kind === 'avis') {
    texteFr = `Madame, Monsieur, nous vous prions de bien vouloir régler la somme de ${m2(total)} correspondant au loyer et aux charges de ${pf}${dueDateLabel ? `, au plus tard le ${dueDateLabel}` : ''}. Merci.`;
    texteAr = `السيد(ة) المحترم(ة)، نرجو منكم أداء مبلغ ${m2(total)} عن واجب الكراء والتكاليف لشهر ${pa}${dueDateLabel ? `، في أجل أقصاه ${dueDateLabel}` : ''}. شكرا.`;
  } else if (kind === 'facture') {
    texteFr = `Facture des sommes dues au titre de la location pour ${pf}. Paiement à réception.`;
    texteAr = `فاتورة المبالغ المستحقة عن الكراء لشهر ${pa}. الأداء عند التوصل.`;
  } else if (kind === 'relance') {
    [titreFr, titreAr] = RELANCE_TITRES[niveau] || RELANCE_TITRES[1];
    const jours = e?.joursRetard || 0;
    if (niveau >= 3) {
      texteFr = `Par la présente, nous vous mettons en demeure de régler la somme de ${m2(reste)} due au titre du loyer de ${pf} dans un délai de 15 jours à compter de la réception de ce courrier. À défaut, nous nous réservons le droit d'engager toute procédure utile.`;
      texteAr = `نوجه إليكم بموجب هذا إنذارا بأداء مبلغ ${m2(reste)} المستحق عن واجب الكراء لشهر ${pa} داخل أجل 15 يوما من تاريخ التوصل بهذه الرسالة، وإلا فإننا نحتفظ بحقنا في اتخاذ جميع الإجراءات القانونية اللازمة.`;
    } else if (niveau === 2) {
      texteFr = `Malgré notre précédent rappel, le loyer de ${pf} reste impayé (${m2(reste)}, ${jours} jours de retard). Nous vous demandons de procéder au règlement sous 8 jours.`;
      texteAr = `رغم تذكيرنا السابق، لا يزال واجب الكراء لشهر ${pa} غير مؤدى (${m2(reste)}، تأخير ${jours} يوما). نطلب منكم الأداء داخل أجل 8 أيام.`;
    } else {
      texteFr = `Sauf erreur de notre part, le règlement du loyer de ${pf} (${m2(reste)}) ne nous est pas parvenu. Nous vous remercions de bien vouloir régulariser dans les meilleurs délais.`;
      texteAr = `ما لم يكن هناك خطأ من جانبنا، لم نتوصل بعد بأداء واجب الكراء لشهر ${pa} (${m2(reste)}). نرجو منكم تسوية الوضعية في أقرب الآجال.`;
    }
  } else if (kind === 'revision' && revision) {
    lignes = [{ fr: 'Loyer actuel', ar: 'الكراء الحالي', montant: revision.avant }, { fr: 'Nouveau loyer', ar: 'الكراء الجديد', montant: revision.apres }];
    total = revision.apres;
    texteFr = `Conformément au bail, le loyer du bien désigné ci-dessus est révisé à compter du ${fmtDate(revision.date)} : ${m2(revision.avant)} → ${m2(revision.apres)}${revision.taux ? ` (+${revision.taux} %)` : ''}.`;
    texteAr = `طبقا لعقد الكراء، تتم مراجعة مبلغ الكراء ابتداء من ${fmtDate(revision.date)}: من ${m2(revision.avant)} إلى ${m2(revision.apres)}${revision.taux ? ` (+${revision.taux}٪)` : ''}.`;
  } else if (kind === 'regularisation' && regul) {
    lignes = [{ fr: 'Quote-part des charges récupérables', ar: 'حصتكم من التكاليف', montant: regul.quotePart }, { fr: 'Provisions déjà versées', ar: 'المبالغ المؤداة مسبقا', montant: regul.provisions }];
    total = Math.abs(regul.solde); reste = regul.solde > 0 ? regul.solde : 0;
    texteFr = `Régularisation des charges pour la période ${pf}. ${regul.solde > 0 ? 'Montant restant dû' : 'Trop-perçu qui vous sera remboursé'} : ${m2(Math.abs(regul.solde))}.`;
    texteAr = `تسوية التكاليف للفترة ${pa}. ${regul.solde > 0 ? 'المبلغ الباقي للأداء' : 'المبلغ الزائد الذي سيرجع إليكم'}: ${m2(Math.abs(regul.solde))}.`;
  }
  return { kind, titreFr, titreAr, numero: '', date, dateLabel: fmtDate(date), bailleur, locataire: { nom: nomL, contact: ten?.contact || '', email: ten?.email || '' },
    bien: { projet, lot: ten?.lot || '' }, periode: month, periodeLabel: pf, periodeAr: pa, lignes, total, paye, reste, dueDateLabel, niveau, texteFr, texteAr };
}

/** Message bilingue accompagnant l'envoi du PDF. */
export function shareMessage(p) {
  const k = DOC_KINDS[p.kind] || DOC_KINDS.facture;
  return `Bonjour ${p.locataire.nom}, veuillez trouver ci-joint votre ${k.court} (${p.periodeLabel}${p.numero ? ', n° ' + p.numero : ''}).\n`
    + `السلام عليكم ${p.locataire.nom}، تجدون رفقته ${k.courtAr} (${p.periodeAr}).`;
}
