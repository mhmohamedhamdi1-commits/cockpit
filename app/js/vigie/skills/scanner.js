// 1. Scanner de marché : filtre l'univers autorisé (actions, ETF) par liquidité, volume, volatilité et qualité des données.
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { annualVol } from './indicators.js';
import { mean, round2, businessDays, addDays } from '../util.js';

export const SCANNER_RULES = Object.freeze({
  minAvgTurnover: 1_000_000, // volume moyen × cours sur 20 séances (devise)
  minAvgVolume: 50_000,      // actions seulement
  minVol: 0.05, maxVol: 0.80, // volatilité annualisée 20 séances
  maxMissingPct: 6,           // % de séances manquantes sur 60 jours ouvrés (les jours fériés comptent comme manquants)
  maxStaleDays: 3,            // ancienneté max de la dernière barre (jours ouvrés)
  allowedTypes: ['action', 'etf'],
});

export function runScanner(ctx, rules = SCANNER_RULES) {
  const { market, now } = ctx;
  const asOf = market.lastDay();
  const window = businessDays(addDays(asOf, -88), asOf).slice(-60);
  const rows = market.instruments().map((inst) => {
    const reasons = [];
    if (!rules.allowedTypes.includes(inst.type)) return { symbol: inst.symbol, name: inst.name, retenu: false, raisons: ['Hors périmètre (ni action ni ETF)'] };
    const bars = market.history(inst.symbol, { to: asOf });
    const last20 = bars.slice(-20);
    const avgVol = mean(last20.map((b) => b.v));
    const turnover = mean(last20.map((b) => b.v * b.c));
    const vol = annualVol(bars.map((b) => b.c), 20);
    const have = new Set(bars.slice(-80).map((b) => b.day));
    const missingPct = (window.filter((d) => !have.has(d)).length / window.length) * 100;
    const lastDay = bars.at(-1)?.day;
    const staleDays = lastDay ? businessDays(lastDay, asOf).length - 1 : Infinity;
    if (!(turnover >= rules.minAvgTurnover)) reasons.push(`Liquidité insuffisante (${round2(turnover ?? 0).toLocaleString('fr-FR')} < ${rules.minAvgTurnover.toLocaleString('fr-FR')} /séance)`);
    // Le nombre de titres échangés n'a de sens que pour les actions ; pour un ETF (teneurs de marché), seuls les capitaux comptent.
    if (inst.type === 'action' && !(avgVol >= rules.minAvgVolume)) reasons.push(`Volume moyen faible (${Math.round(avgVol ?? 0)})`);
    if (vol == null || vol < rules.minVol || vol > rules.maxVol) reasons.push(`Volatilité hors bornes (${vol == null ? 'n/d' : round2(vol * 100) + ' %'})`);
    if (missingPct > rules.maxMissingPct) reasons.push(`Données lacunaires (${round2(missingPct)} % de séances manquantes)`);
    if (staleDays > rules.maxStaleDays) reasons.push(`Dernière cotation trop ancienne (${lastDay ?? 'aucune'})`);
    return { symbol: inst.symbol, isin: inst.isin, name: inst.name, type: inst.type, retenu: reasons.length === 0, raisons: reasons,
      mesures: { volumeMoyen20: Math.round(avgVol ?? 0), capitauxMoyens20: round2(turnover), volatiliteAnn20Pct: vol == null ? null : round2(vol * 100), seancesManquantesPct: round2(missingPct), derniereBarre: lastDay ?? null } };
  });
  return skillResult({ id: 'scanner', nom: 'Scanner de marché', statut: dataStatus(market), asOf, now,
    resultat: { regles: rules, retenus: rows.filter((r) => r.retenu).map((r) => r.symbol), lignes: rows },
    sources: sourcesOf(market),
    limites: ['Calendrier sans jours fériés : un jour férié compte comme séance manquante (tolérance 6 %)', 'Seuils fixes, non adaptés à la taille du compte', 'Pas de filtre sur la profondeur de carnet (non disponible)'] });
}
