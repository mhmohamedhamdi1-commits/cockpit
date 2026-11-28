// Moteur de recommandations (pur, sans DOM ni réseau : testé dans tests/reco.test.mjs).
//   1. planArgent()      : que faire de mon argent ? (épargne de précaution, argent qui dort, répartition, PER, programme mensuel)
//   2. analyseTitre()    : signal Acheter / Opportunité / Renforcer / Conserver / Alléger / Vendre à partir du consensus des analystes
//   3. diagnosticPortefeuille() : concentration, diversification, socle ETF
//   4. scoreIpo()        : lecture d'une introduction en bourse récente ou à venir
//   5. analyseAnnonce()  : rentabilité d'un appartement (brut, net, cash-flow, rendement de l'apport, comparaison au marché)
//   6. classerZones()    : où investir en immobilier locatif selon le budget
// Ce ne sont pas des conseils en investissement réglementés : des règles simples, transparentes et expliquées à l'écran.
import { futureValue } from './goals-calc.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r0 = (v) => Math.round(v || 0);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const NF = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const n0 = (v) => NF.format(Math.round(v || 0)).replace(/\u202f/g, '\u00a0').replace('-', '−');
const fe = (v) => `${n0(v)}\u00a0€`;   // 12 345 €

// ---------------------------------------------------------------------------------------------
// Hypothèses par défaut (modifiables dans l'écran ; date de référence affichée)
// ---------------------------------------------------------------------------------------------
export const HYPOTHESES = {
  maj: '2026-11',
  livret: 0.015,        // Livret A / LDDS (taux réglementé, à vérifier : il change en février et en août)
  inflation: 0.018,
  etf: 0.065,           // ETF actions monde, rendement annuel moyen de long terme (non garanti)
  fondsEuro: 0.025,     // assurance-vie, fonds en euros
  scpi: 0.045,          // SCPI / pierre-papier
  immo: 0.055,          // locatif net avant impôt
  startups: 0.08,       // très risqué : la moyenne cache beaucoup de pertes totales
  plafondPea: 150000, plafondLivretA: 22950, plafondLdds: 12000,
};

export const PROFILS = {
  prudent: { label: 'Prudent', desc: 'Préserver le capital, peu de volatilité', poids: { etf: 30, fondsEuro: 40, scpi: 15, per: 15, immo: 0, actions: 0, startups: 0 } },
  equilibre: { label: 'Équilibré', desc: 'Faire croître l’argent sur 8 ans et plus, avec des baisses passagères acceptées', poids: { etf: 45, fondsEuro: 10, scpi: 0, per: 15, immo: 20, actions: 5, startups: 5 } },
  dynamique: { label: 'Dynamique', desc: 'Maximiser la croissance sur 10 ans et plus, fortes variations acceptées', poids: { etf: 50, fondsEuro: 0, scpi: 0, per: 10, immo: 15, actions: 15, startups: 10 } },
};

const POCHES = {
  etf: { label: 'ETF actions monde', enveloppe: 'PEA (ETF éligible MSCI World / S&P 500), sinon assurance-vie', risque: 'moyen', horizon: '8 ans et plus', taux: 'etf',
    pourquoi: 'Le socle : des milliers d’entreprises en un seul achat, frais très bas (0,1 à 0,4 %/an). Après 5 ans, les gains du PEA ne paient que les prélèvements sociaux.' },
  fondsEuro: { label: 'Assurance-vie (fonds en euros)', enveloppe: 'Assurance-vie en ligne sans frais d’entrée', risque: 'faible', horizon: '3 ans et plus', taux: 'fondsEuro',
    pourquoi: 'Capital garanti, disponible, et fiscalité allégée après 8 ans. La poche « sécurité » au-delà de l’épargne de précaution.' },
  scpi: { label: 'SCPI (immobilier en parts)', enveloppe: 'Assurance-vie ou en direct', risque: 'moyen', horizon: '8 ans et plus', taux: 'scpi',
    pourquoi: 'De l’immobilier sans gestion, loyers versés chaque trimestre ; attention aux frais d’entrée (8 à 10 %).' },
  per: { label: 'PER (retraite)', enveloppe: 'PER individuel en ligne, gestion pilotée ou ETF', risque: 'moyen', horizon: 'retraite', taux: 'etf',
    pourquoi: 'Chaque euro versé baisse ton revenu imposable : avec une tranche à 30 % ou plus, l’État finance une grosse part du versement. Argent bloqué jusqu’à la retraite (sauf achat de la résidence principale).' },
  immo: { label: 'Immobilier locatif (apport)', enveloppe: 'Achat en direct (France ou Maroc) avec crédit', risque: 'moyen', horizon: '10 ans et plus', taux: 'immo',
    pourquoi: 'Mettre de côté l’apport d’un prochain achat locatif : l’effet de levier du crédit multiplie le rendement de l’apport. Voir l’onglet Immobilier.' },
  actions: { label: 'Actions choisies (opportunités)', enveloppe: 'PEA (actions européennes) ou compte-titres', risque: 'élevé', horizon: '5 ans et plus', taux: 'etf',
    pourquoi: 'Une petite poche pour les idées de l’onglet Bourse (consensus « achat », replis temporaires) : jamais plus de 5 % du patrimoine sur une seule action.' },
  startups: { label: 'Startups & financement participatif', enveloppe: 'Plateformes agréées (AMF / PSFP européen)', risque: 'très élevé', horizon: '7 à 10 ans', taux: 'startups',
    pourquoi: 'Potentiel fort mais perte totale possible et argent bloqué : à diversifier sur 10 projets ou plus, et à limiter à 5 à 10 % du patrimoine.' },
};
export const POCHE = POCHES;

// ---------------------------------------------------------------------------------------------
// 1. Que faire de mon argent ?
// ---------------------------------------------------------------------------------------------
// i = { liquide, bloque, bourse, immo, depMensuelles, revMensuels, epargneMensuelle, salaireAnnuel, tmi, profil, moisPrecaution,
//       besoinsCourtTerme (objectifs < 2 ans, impôt à payer…), pea (déjà investi au PEA), concentration (part de la 1re ligne de bourse), h (hypothèses) }
export function planArgent(i) {
  const h = { ...HYPOTHESES, ...(i.h || {}) };
  const profil = PROFILS[i.profil] ? i.profil : 'equilibre';
  const mois = clamp(Number(i.moisPrecaution) || 6, 1, 24);
  const dep = Math.max(0, i.depMensuelles || 0);
  const precautionCible = r0(Math.max(dep * mois, 3000));
  const liquide = Math.max(0, i.liquide || 0);
  const besoins = Math.max(0, i.besoinsCourtTerme || 0);
  const precautionManque = Math.max(0, precautionCible - liquide);
  const excedent = Math.max(0, liquide - precautionCible - besoins);
  const epargne = Math.max(0, i.epargneMensuelle || 0);
  const tmi = isNum(i.tmi) ? i.tmi : null;

  // poids du profil, adaptés : PER seulement si tranche ≥ 30 %, SCPI → ETF si pas de place, immo/startups plafonnés
  const p = { ...PROFILS[profil].poids };
  if (tmi == null || tmi < 0.3) { p.etf += p.per; p.per = 0; }
  const total = Object.values(p).reduce((a, b) => a + b, 0) || 1;
  const placePea = Math.max(0, h.plafondPea - (i.pea || 0));

  const investAujourdhui = excedent;
  // épargne du mois : d'abord la précaution (70 % tant qu'elle n'est pas complète), le reste investi, 15 % de marge pour l'imprévu
  const mensuelPrecaution = precautionManque > 0 ? r0(Math.min(precautionManque, epargne * 0.7)) : 0;
  const mensuelInvesti = r0(Math.max(0, epargne - mensuelPrecaution) * 0.85);
  const moisPrecautionRestants = mensuelPrecaution > 0 ? Math.ceil(precautionManque / mensuelPrecaution) : null;
  const allocation = Object.entries(p).filter(([, w]) => w > 0).map(([k, w]) => {
    const part = w / total;
    return { id: k, ...POCHES[k], pct: part, montant: r0(investAujourdhui * part), mensuel: r0(mensuelInvesti * part), rendement: h[POCHES[k].taux] };
  }).sort((a, b) => b.pct - a.pct);
  const etfLine = allocation.find((a) => a.id === 'etf');
  if (etfLine && etfLine.montant > placePea) etfLine.note = `Plafond du PEA atteint au-delà de ${fe(placePea)} : le surplus va en assurance-vie (unités de compte ETF).`;

  // PER : plafond ≈ 10 % des revenus professionnels (minimum légal ≈ 4 637 €), économie = versement × TMI
  const plafondPer = r0(Math.max(4637, (i.salaireAnnuel || 0) * 0.1));
  const perLine = allocation.find((a) => a.id === 'per');
  const perVerse = perLine ? Math.min(plafondPer, perLine.montant + perLine.mensuel * 12) : 0;
  const economieImpot = perLine && tmi ? r0(perVerse * tmi) : 0;

  // coût de l'argent qui dort : excédent laissé sur un compte courant à 0 % vs placé selon le profil
  const rendementMoyen = allocation.reduce((s, a) => s + a.pct * a.rendement, 0) || h.etf;
  const perteInflation = r0(excedent * h.inflation);
  const manqueAGagner = r0(excedent * rendementMoyen);
  const ans = 10;
  const projection = Array.from({ length: ans + 1 }, (_, y) => ({
    annee: y,
    investi: r0(futureValue(excedent, mensuelInvesti, rendementMoyen, y * 12)),
    dort: r0((excedent + mensuelInvesti * 12 * y) / Math.pow(1 + h.inflation, y)),   // pouvoir d'achat si rien n'est placé
  }));

  const actions = [];
  if (precautionManque > 0) actions.push({ prio: 1, kind: 'warn', titre: `Compléter l’épargne de précaution : ${fe(precautionManque)}`,
    texte: `Cible : ${mois} mois de dépenses typiques (${fe(dep)}/mois) = ${fe(precautionCible)}, sur Livret A puis LDDS (disponibles, sans impôt).${mensuelPrecaution ? ` Verse ${fe(mensuelPrecaution)} par mois : objectif atteint en ${moisPrecautionRestants} mois.` : ''} Priorité avant tout placement risqué.` });
  else actions.push({ prio: 1, kind: 'good', titre: 'Épargne de précaution : OK', texte: `${mois} mois de dépenses (${fe(precautionCible)}) sont couverts par tes comptes disponibles. Au-delà, l’argent doit travailler.` });
  if (besoins > 0) actions.push({ prio: 2, kind: 'info', titre: `Garder ${fe(besoins)} pour tes projets à moins de 2 ans`, texte: 'Objectifs proches et sommes à payer : sur un livret ou un compte à terme, pas en bourse (risque de baisse au mauvais moment).' });
  if (excedent >= 500) {
    const fois = excedent > Math.max(epargne * 3, 10000) ? 6 : 1;
    actions.push({ prio: 2, kind: 'bad', titre: `${fe(excedent)} dorment : à investir${fois > 1 ? ' en 6 fois' : ''}`,
      texte: `Laissés sur un compte, ils perdent environ ${fe(perteInflation)} de pouvoir d’achat par an et ratent environ ${fe(manqueAGagner)}/an de gains (hypothèse ${(rendementMoyen * 100).toFixed(1).replace('.', ',')} %/an). ${fois > 1 ? `Investis ${fe(excedent / fois)} par mois pendant 6 mois pour lisser le point d’entrée.` : 'Répartition proposée ci-dessous.'}` });
  }
  if (mensuelInvesti > 0) actions.push({ prio: 3, kind: 'info', titre: `Programme automatique : ${fe(mensuelInvesti)} par mois`, texte: 'Virements programmés le lendemain du salaire, répartis selon les poches ci-dessous. L’investissement régulier évite d’avoir à « choisir le bon moment ».' });
  if (perLine && economieImpot > 0) actions.push({ prio: 3, kind: 'good', titre: `PER : jusqu’à ${fe(economieImpot)} d’impôt en moins`, texte: `Avec ta tranche à ${Math.round(tmi * 100)} %, verser ${fe(perVerse)} (plafond estimé ${fe(plafondPer)}) réduit ton impôt d’environ ${fe(economieImpot)}. À faire avant le 31 décembre.` });
  else if (tmi != null && tmi < 0.3) actions.push({ prio: 4, kind: 'info', titre: 'PER : peu intéressant pour l’instant', texte: `Tranche à ${Math.round(tmi * 100)} % : l’économie d’impôt ne compense pas le blocage ; le PEA est plus souple.` });
  if (i.concentration && i.concentration.part > 0.25) {
    const aVendre = r0((i.concentration.part - 0.15) * (i.bourse || 0));
    actions.push({ prio: 2, kind: 'warn', titre: `Bourse trop concentrée sur ${i.concentration.nom}`, texte: `${Math.round(i.concentration.part * 100)} % du portefeuille sur une seule ligne : allège progressivement (≈ ${fe(aVendre)} pour revenir à 15 %) au profit d’un ETF monde.${precautionManque > 0 ? ' Une partie de la vente peut constituer ton épargne de précaution.' : ''}${i.concentration.latentPct != null && i.concentration.latentPct < 0 ? ' La moins-value réalisée est déductible de tes plus-values des 10 années suivantes (compte-titres).' : ''}` });
  }
  if ((i.bourse || 0) > 0 && i.aEtf === false) actions.push({ prio: 3, kind: 'warn', titre: 'Pas de socle ETF dans le portefeuille', texte: 'Ton portefeuille n’a que des actions individuelles : ajoute un ETF monde comme base (60 % ou plus de la poche bourse).' });
  const global = (i.liquide || 0) + (i.bloque || 0) + (i.bourse || 0) + (i.immo || 0);
  if (global > 0 && (i.immo || 0) / global > 0.7) actions.push({ prio: 4, kind: 'info', titre: 'Patrimoine très immobilier', texte: `${Math.round((i.immo / global) * 100)} % de ton patrimoine est dans l’immobilier (peu liquide, un seul pays) : les nouveaux versements devraient aller d’abord vers les actifs financiers.` });
  actions.sort((a, b) => a.prio - b.prio);

  return { profil, mois, precautionCible, precautionManque, besoins, excedent, epargne, mensuelInvesti, mensuelPrecaution, moisPrecautionRestants, allocation, rendementMoyen, perteInflation, manqueAGagner,
    plafondPer, economieImpot, projection, actions, h };
}

// ---------------------------------------------------------------------------------------------
// 2. Bourse : lecture du consensus des analystes
// ---------------------------------------------------------------------------------------------
// a = { prix, cible, nbAnalystes, recoMoyenne (1 = achat fort … 5 = vente), haut52, bas52, marge, croissanceCA, per }
// o = { detenu, poids (part du portefeuille), pv (plus-value latente en %) }
export const SIGNALS = {
  opportunite: { label: 'Opportunité (repli)', kind: 'good', ordre: 1 },
  acheter: { label: 'Acheter', kind: 'good', ordre: 2 },
  renforcer: { label: 'Renforcer', kind: 'good', ordre: 3 },
  surveiller: { label: 'À surveiller', kind: 'info', ordre: 4 },
  conserver: { label: 'Conserver', kind: 'mute', ordre: 5 },
  alleger: { label: 'Alléger', kind: 'warn', ordre: 6 },
  vendre: { label: 'Vendre', kind: 'bad', ordre: 7 },
  eviter: { label: 'À éviter', kind: 'bad', ordre: 7 },
  inconnu: { label: 'Données insuffisantes', kind: 'mute', ordre: 8 },
};
const recoTxt = (m) => (m <= 1.5 ? 'achat fort' : m <= 2.2 ? 'achat' : m <= 2.8 ? 'conserver' : m <= 3.5 ? 'sous-performance' : 'vente');
export function analyseTitre(a, o = {}) {
  const raisons = [];
  const n = a.nbAnalystes || 0, m = isNum(a.recoMoyenne) ? a.recoMoyenne : null;
  const upside = a.cible > 0 && a.prix > 0 ? a.cible / a.prix - 1 : null;
  const drawdown = a.haut52 > 0 && a.prix > 0 ? a.prix / a.haut52 - 1 : null;
  const out = (signal, extra = {}) => {
    const score = (m != null ? (2.6 - m) * 20 : 0) + (upside != null ? upside * 100 : 0) + (drawdown != null && drawdown <= -0.2 ? 8 : 0) + Math.min(n, 30) / 3 + (extra.bonus || 0);
    return { signal, ...SIGNALS[signal], upside, drawdown, score: Math.round(score * 10) / 10, raisons };
  };
  if (drawdown != null) raisons.push(drawdown <= -0.2 ? `À ${Math.round(-drawdown * 100)} % sous son plus haut sur 1 an` : drawdown >= -0.03 ? 'Proche de son plus haut sur 1 an' : `${Math.round(-drawdown * 100)} % sous son plus haut sur 1 an`);
  if (o.detenu && o.poids > 0.25) raisons.push(`Pèse ${Math.round(o.poids * 100)} % de ton portefeuille`);
  if (n < 3 || m == null || upside == null) {
    if (o.detenu && o.poids > 0.3) return out('alleger');
    raisons.unshift(n ? `Seulement ${n} analyste${n > 1 ? 's' : ''}` : 'Pas de consensus d’analystes publié (ETF, fonds ou petite valeur)');
    return out('inconnu');
  }
  raisons.unshift(`Consensus de ${n} analystes : ${recoTxt(m)} (${m.toFixed(1).replace('.', ',')}/5)`, `Objectif moyen ${a.cible.toFixed(2).replace('.', ',')} : ${upside >= 0 ? '+' : ''}${Math.round(upside * 100)} % de potentiel`);
  const sain = (a.marge == null || a.marge > 0) && (a.croissanceCA == null || a.croissanceCA > -0.1);
  if (a.marge != null && a.marge <= 0) raisons.push('Entreprise non rentable aujourd’hui');
  if (a.croissanceCA != null && a.croissanceCA > 0.1) raisons.push(`Chiffre d’affaires +${Math.round(a.croissanceCA * 100)} % sur un an`);
  if (m >= 3.5 || upside <= -0.1) return out(o.detenu ? 'vendre' : 'eviter');
  if (o.detenu && (o.poids > 0.25 || m >= 3.0 || upside <= -0.03)) return out('alleger');
  if (drawdown != null && drawdown <= -0.2 && m <= 2.3 && upside >= 0.2 && sain) { if (o.detenu) raisons.push('Repli temporaire : renforcer en plusieurs fois peut abaisser ton prix de revient'); return out(o.detenu ? 'renforcer' : 'opportunite', { bonus: 5 }); }
  if (m <= 2.0 && upside >= 0.15 && sain) return out(o.detenu ? 'renforcer' : 'acheter');
  if (m <= 2.5 && upside >= 0.08) return out(o.detenu ? 'conserver' : 'surveiller');
  return out('conserver');
}
// Meilleures idées (non détenues) : opportunités puis achats, triées par score
// (au plus 3 idées par secteur : quand tout un secteur chute, la liste reste diversifiée)
export function meilleuresIdees(items, detenus = new Set(), n = 12, parSecteur = 3) {
  const sorted = items.filter((a) => !detenus.has(a.symbole)).map((a) => ({ ...a, ...analyseTitre(a) }))
    .filter((x) => x.signal === 'opportunite' || x.signal === 'acheter').sort((a, b) => (a.ordre - b.ordre) || (b.score - a.score));
  const per = {}, out = [];
  for (const x of sorted) { const k = x.secteur || '?'; if ((per[k] || 0) >= parSecteur) continue; per[k] = (per[k] || 0) + 1; out.push(x); if (out.length >= n) break; }
  return out;
}
export function replisTemporaires(items, n = 8) {
  return items.map((a) => ({ ...a, ...analyseTitre(a) })).filter((x) => x.drawdown != null && x.drawdown <= -0.2 && x.upside != null && x.upside >= 0.15 && (x.recoMoyenne || 9) <= 2.5)
    .sort((a, b) => a.drawdown - b.drawdown).slice(0, n);
}

// ---------------------------------------------------------------------------------------------
// 3. Diagnostic du portefeuille : positions = [{ symbole, nom, type, valeur, secteur }]
// ---------------------------------------------------------------------------------------------
export function diagnosticPortefeuille(positions) {
  const total = positions.reduce((s, p) => s + (p.valeur || 0), 0);
  if (!(total > 0)) return { total: 0, points: [], aEtf: false, concentration: null };
  const isFund = (p) => p.type === 'ETF' || p.type === 'Fonds';
  const sorted = [...positions].filter((p) => !isFund(p)).sort((a, b) => b.valeur - a.valeur);
  const top = sorted[0] || null, partTop = top ? top.valeur / total : 0;   // latentPct de la ligne transmis pour le conseil fiscal
  const etf = positions.filter(isFund).reduce((s, p) => s + p.valeur, 0) / total;
  const secteurs = new Map(); for (const p of positions) secteurs.set(p.secteur || 'Non classé', (secteurs.get(p.secteur || 'Non classé') || 0) + p.valeur);
  const [secTop, secVal] = [...secteurs.entries()].sort((a, b) => b[1] - a[1])[0];
  const points = [];
  if (top) points.push(partTop > 0.25 ? { kind: 'warn', texte: `${top.nom || top.symbole} pèse ${Math.round(partTop * 100)} % : une seule mauvaise nouvelle peut coûter cher. Cible : moins de 10 à 15 % par action.` }
    : { kind: 'good', texte: `Aucune action ne dépasse ${Math.round(partTop * 100)} % du portefeuille.` });
  points.push(etf >= 0.5 ? { kind: 'good', texte: `Socle diversifié : ${Math.round(etf * 100)} % en ETF / fonds.` }
    : { kind: 'warn', texte: `Seulement ${Math.round(etf * 100)} % en ETF / fonds : vise 60 % ou plus (ETF monde) pour réduire le risque.` });
  if (secVal / total > 0.4 && secTop !== 'ETF / fonds diversifiés') points.push({ kind: 'warn', texte: `Secteur dominant : ${secTop} (${Math.round((secVal / total) * 100)} %).` });
  if (positions.length < 5 && etf < 0.5) points.push({ kind: 'info', texte: `${positions.length} ligne${positions.length > 1 ? 's' : ''} seulement : diversifie via un ETF plutôt qu’en multipliant les actions.` });
  const horsUe = positions.filter((p) => p.compte === 'PEA' && p.type !== 'ETF' && p.type !== 'Fonds' && p.symbole && !/\.(PA|AS|BR|DE|MI|MC|LS|HE|VI|IR|ST|CO|OL|F|DU|MU|SG|BE|HM|LU)$/i.test(p.symbole));
  if (horsUe.length) points.push({ kind: 'warn', texte: `${horsUe.map((p) => p.nom || p.symbole).join(', ')} : action${horsUe.length > 1 ? 's' : ''} hors Union européenne, non éligible${horsUe.length > 1 ? 's' : ''} au PEA. Vérifie le compte indiqué dans tes ordres (compte-titres ?).` });
  return { total, points, aEtf: etf > 0, partEtf: etf, concentration: top ? { nom: top.nom || top.symbole, symbole: top.symbole, part: partTop, latentPct: top.latentPct ?? null } : null };
}

// ---------------------------------------------------------------------------------------------
// 4. Introductions en bourse
// ---------------------------------------------------------------------------------------------
export function scoreIpo(x, today = '') {
  const tags = []; let score = 0;
  if (x.montant >= 1e9) { tags.push('Très grosse opération'); score += 3; } else if (x.montant >= 2e8) { tags.push('Opération significative'); score += 2; } else if (x.montant && x.montant < 5e7) { tags.push('Petite capitalisation (très risqué)'); score -= 2; }
  if (isNum(x.perf)) {
    if (x.perf >= 0.5) { tags.push(`+${Math.round(x.perf * 100)} % depuis l’introduction (attention à l’euphorie)`); score += 1; }
    else if (x.perf >= 0.05) { tags.push(`+${Math.round(x.perf * 100)} % depuis l’introduction`); score += 2; }
    else if (x.perf <= -0.2) { tags.push(`${Math.round(x.perf * 100)} % sous le prix d’introduction`); score -= 1; }
    else tags.push(`${x.perf >= 0 ? '+' : ''}${Math.round(x.perf * 100)} % depuis l’introduction`);
  }
  if (x.prixIntro && x.prixIntro < 5) { tags.push('Action à moins de 5 $ (penny stock)'); score -= 2; }
  const conseil = score >= 3 ? 'À étudier : attendre la publication des 2 premiers trimestres de résultats et la fin de la période de blocage (≈ 180 jours) avant d’entrer.'
    : score >= 1 ? 'À suivre : IPO récentes très volatiles, ne pas dépasser 1 à 2 % du portefeuille.'
      : 'Prudence : profil spéculatif.';
  return { score, tags, conseil };
}

// ---------------------------------------------------------------------------------------------
// 5. Analyse d'une annonce immobilière
// ---------------------------------------------------------------------------------------------
// a = { prix, surface, loyer (mensuel), fraisPct, travaux, chargesAn, taxeAn, vacanceMois, gestionPct, apport, taux, duree (ans), assurancePct, courteDuree }
// zone = { prixM2, loyerM2 } facultatif (comparaison au marché)
export function mensualite(capital, tauxAn, ans) {
  if (!(capital > 0) || !(ans > 0)) return 0;
  const r = tauxAn / 12, n = ans * 12;
  return r ? (capital * r) / (1 - Math.pow(1 + r, -n)) : capital / n;
}
export function analyseAnnonce(a, zone = null) {
  const prix = Number(a.prix) || 0, surface = Number(a.surface) || 0;
  const loyer = Number(a.loyer) || (zone && zone.loyerM2 && surface ? zone.loyerM2 * surface : 0);
  const frais = prix * (isNum(a.fraisPct) ? a.fraisPct : 0.08);
  const cout = prix + frais + (Number(a.travaux) || 0);
  const loyersAn = loyer * (12 - clamp(isNum(a.vacanceMois) ? a.vacanceMois : 1, 0, 12));
  const gestion = loyersAn * (Number(a.gestionPct) || 0);
  const charges = (Number(a.chargesAn) || 0) + (Number(a.taxeAn) || 0) + gestion;
  const netAn = loyersAn - charges;
  const brut = cout ? (loyer * 12) / cout : 0, net = cout ? netAn / cout : 0;
  const apport = Math.min(cout, Math.max(0, Number(a.apport) || 0));
  const emprunt = Math.max(0, cout - apport);
  const mens = mensualite(emprunt, isNum(a.taux) ? a.taux : 0.035, Number(a.duree) || 20);
  const assurance = emprunt * (isNum(a.assurancePct) ? a.assurancePct : 0.003) / 12;
  const cashflow = netAn / 12 - mens - assurance;
  const interetsAn1 = emprunt * (isNum(a.taux) ? a.taux : 0.035);
  const rendementApport = apport > 0 ? (netAn - interetsAn1 - assurance * 12) / apport : null;
  const prixM2 = surface ? prix / surface : null, loyerM2 = surface ? loyer / surface : null;
  const ecartPrix = zone && zone.prixM2 && prixM2 ? prixM2 / zone.prixM2 - 1 : null;
  const ecartLoyer = zone && zone.loyerM2 && loyerM2 ? loyerM2 / zone.loyerM2 - 1 : null;
  const forts = [], faibles = [];
  if (net >= 0.06) forts.push(`Rendement net élevé (${(net * 100).toFixed(1).replace('.', ',')} %)`); else if (net < 0.035) faibles.push(`Rendement net faible (${(net * 100).toFixed(1).replace('.', ',')} %)`);
  if (cashflow >= 0) forts.push(`Cash-flow positif : +${n0(cashflow)} par mois après crédit`); else faibles.push(`Effort d’épargne : ${n0(cashflow)} par mois après crédit`);
  if (ecartPrix != null) (ecartPrix <= -0.08 ? forts : ecartPrix >= 0.1 ? faibles : []).push(`Prix au m² ${ecartPrix <= 0 ? '' : '+'}${Math.round(ecartPrix * 100)} % vs le marché du quartier`);
  if (ecartLoyer != null && ecartLoyer > 0.15) faibles.push(`Loyer supposé ${Math.round(ecartLoyer * 100)} % au-dessus du marché : à vérifier`);
  if (a.courteDuree) faibles.push('Location courte durée : revenus variables, réglementation et gestion à prévoir');
  const verdict = net >= 0.07 && cashflow >= -50 ? { label: 'Excellente affaire', kind: 'good' } : net >= 0.05 ? { label: 'Bonne affaire', kind: 'good' } : net >= 0.035 ? { label: 'Correcte', kind: 'warn' } : { label: 'Peu rentable', kind: 'bad' };
  return { cout: r0(cout), frais: r0(frais), loyer: r0(loyer), loyersAn: r0(loyersAn), charges: r0(charges), netAn: r0(netAn), brut, net, apport: r0(apport), emprunt: r0(emprunt),
    mensualite: r0(mens + assurance), cashflow: r0(cashflow), rendementApport, prixM2, loyerM2, ecartPrix, ecartLoyer, forts, faibles, verdict };
}

// ---------------------------------------------------------------------------------------------
// 6. Où investir : zones classées (rendement net estimé, tension, risque) et budget
// ---------------------------------------------------------------------------------------------
const NET_RATIO = { France: 0.74, Maroc: 0.8 };   // charges, taxe foncière / TSC, vacance, entretien (avant impôt)
export function classerZones(zones, { pays = '', ville = '', budgetEur = 0, tauxMad = 0.092, surface = 50, tri = 'net' } = {}) {
  const rows = zones.filter((z) => (!pays || z.pays === pays) && (!ville || z.ville === ville)).map((z) => {
    const brut = isNum(z.rendementBrut) ? z.rendementBrut / 100 : (z.loyerM2 * 12) / z.prixM2;
    const net = brut * (NET_RATIO[z.pays] || 0.75);
    const prixEur = z.prixM2 * surface * (z.devise === 'MAD' ? tauxMad : 1);
    const bonus = (z.tension === 'forte' ? 0.004 : z.tension === 'faible' ? -0.006 : 0) + (z.risque === 'faible' ? 0.003 : z.risque === 'élevé' ? -0.008 : 0);
    return { ...z, brut, net, scoreZone: net + bonus, prixEur: r0(prixEur), accessible: budgetEur ? prixEur * 1.1 <= budgetEur : true };
  });
  return rows.sort((a, b) => (tri === 'prix' ? a.prixEur - b.prixEur : b.scoreZone - a.scoreZone));
}

// Capacité d'achat : apport + emprunt possible (taux d'effort 35 %)
export function capaciteAchat({ revenusMensuels = 0, chargesCredit = 0, apport = 0, taux = 0.035, duree = 20 } = {}) {
  const mensMax = Math.max(0, revenusMensuels * 0.35 - chargesCredit);
  const r = taux / 12, n = duree * 12;
  const emprunt = r ? mensMax * (1 - Math.pow(1 + r, -n)) / r : mensMax * n;
  return { mensMax: r0(mensMax), emprunt: r0(emprunt), budget: r0(emprunt + apport) };
}

// Liens de recherche d'annonces (recherche ciblée sur chaque site, toujours valide)
export function liensAnnonces(z) {
  const q = (site, words) => `https://www.google.com/search?q=${encodeURIComponent(`site:${site} ${words}`)}`;
  const lieu = `${z.zone && !/moyenne|centre-ville/i.test(z.zone) ? z.zone + ' ' : ''}${z.ville}`;
  if (z.pays === 'Maroc') return [
    { label: 'Mubawab', url: q('mubawab.ma', `appartement à vendre ${lieu}`) },
    { label: 'Avito', url: q('avito.ma', `appartement à vendre ${lieu}`) },
    { label: 'Yakeey', url: q('yakeey.com', `appartement à vendre ${lieu}`) },
    { label: 'Sarouty', url: q('sarouty.ma', `appartement à vendre ${lieu}`) },
  ];
  return [
    { label: 'SeLoger', url: q('seloger.com', `achat appartement ${lieu}`) },
    { label: 'Leboncoin', url: q('leboncoin.fr', `ventes immobilières appartement ${lieu}`) },
    { label: 'Bien’ici', url: q('bienici.com', `achat appartement ${lieu}`) },
    { label: 'PAP', url: q('pap.fr', `vente appartement ${lieu}`) },
  ];
}

// ---------------------------------------------------------------------------------------------
// Startups & financement participatif : plateformes de référence (régulées) et règles de prudence
// ---------------------------------------------------------------------------------------------
export const PLATEFORMES = [
  { nom: 'WiSEED', type: 'Startups, PME, immobilier', ticket: 'dès 100 €', regul: 'PSFP agréé (AMF)', url: 'https://www.wiseed.com' },
  { nom: 'Anaxago', type: 'Startups santé / tech, immobilier', ticket: 'dès 1 000 €', regul: 'PSFP agréé (AMF)', url: 'https://www.anaxago.com' },
  { nom: 'Sowefund', type: 'Startups (avec fonds et business angels)', ticket: 'dès 100 €', regul: 'PSFP agréé (AMF)', url: 'https://www.sowefund.com' },
  { nom: 'Tudigo', type: 'PME et commerces locaux, prêts et actions', ticket: 'dès 50 €', regul: 'PSFP agréé (AMF)', url: 'https://www.tudigo.co' },
  { nom: 'LITA.co', type: 'Entreprises à impact', ticket: 'dès 100 €', regul: 'PSFP agréé (AMF)', url: 'https://fr.lita.co' },
  { nom: 'Republic Europe (ex-Seedrs)', type: 'Startups européennes', ticket: 'dès 10 €', regul: 'Plateforme européenne régulée', url: 'https://europe.republic.com' },
  { nom: 'Crowdcube', type: 'Startups européennes et britanniques', ticket: 'dès 10 €', regul: 'PSFP européen', url: 'https://www.crowdcube.eu' },
  { nom: 'France Angels', type: 'Réseaux de business angels (tickets plus élevés)', ticket: '5 000 € et plus', regul: 'Fédération des réseaux', url: 'https://www.franceangels.org' },
];
export const REGLES_STARTUPS = [
  'Ne jamais dépasser 5 à 10 % du patrimoine financier : considérer chaque euro comme potentiellement perdu.',
  'Diversifier sur 10 à 20 projets : quelques réussites compensent les échecs.',
  'Horizon 7 à 10 ans, sans revente possible avant : n’y mettre que de l’argent dont tu n’auras pas besoin.',
  'Vérifier l’agrément (PSFP / AMF), les co-investisseurs professionnels, le chiffre d’affaires réel et la valorisation.',
  'Réduction d’impôt possible (IR-PME / « Madelin ») : 18 % à 25 % du montant investi selon l’année, contre une conservation de 5 ans.',
  'Crowdfunding immobilier (8 à 11 % affichés) : risque de retards et de pertes, rester sous 5 % et sur des opérateurs expérimentés.',
];
