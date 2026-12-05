// 4. Calendrier des événements : résultats, annonces économiques… susceptibles d'affecter une position.
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { addDays, businessDays } from '../util.js';

export function runCalendar(ctx, { symbols = [], horizonDays = 30, alertBusinessDays = 3 } = {}) {
  const { market, now } = ctx;
  const asOf = market.lastDay();
  if (market.meta.capabilities?.events === false) return skillResult({ id: 'calendar', nom: 'Calendrier des événements', statut: 'indisponible', asOf, now, resultat: { evenements: [], alertes: [], seuilAlerteSeances: alertBusinessDays }, sources: sourcesOf(market),
    raison: 'Aucun calendrier gratuit et vérifié n\'est encore branché (résultats d\'entreprises, BCE, inflation)', limites: ['À brancher : calendriers officiels BCE / Eurostat / INSEE et agendas financiers des sociétés'] });
  const evs = market.events({ from: asOf, to: addDays(asOf, horizonDays), knownAt: asOf })
    .filter((e) => e.symbols.includes('*') || !symbols.length || e.symbols.some((s) => symbols.includes(s)))
    .sort((a, b) => (a.day < b.day ? -1 : 1))
    .map((e) => {
      const inDays = businessDays(asOf, e.day).length - 1;
      return { ...e, dansSeances: inDays, proche: inDays <= alertBusinessDays, concerne: e.symbols.includes('*') ? 'Tout le marché' : e.symbols.join(', ') };
    });
  return skillResult({ id: 'calendar', nom: 'Calendrier des événements', statut: dataStatus(market), asOf, now,
    resultat: { evenements: evs, alertes: evs.filter((e) => e.proche && !e.symbols.includes('*')), seuilAlerteSeances: alertBusinessDays },
    sources: sourcesOf(market),
    limites: ['Seuls les événements annoncés à la date d\'analyse sont listés', 'Dates susceptibles d\'être modifiées par l\'émetteur'] });
}

/** Événement propre à un actif dans les N prochaines séances ? (utilisé par la synthèse et le timing). */
export function upcomingFor(market, symbol, n = 3) {
  const asOf = market.lastDay();
  return market.events({ from: asOf, to: addDays(asOf, n * 2 + 2), knownAt: asOf })
    .filter((e) => e.symbols.includes(symbol) && businessDays(asOf, e.day).length - 1 <= n);
}
