// Contrat commun des 12 « Trader Skills » : chaque module renvoie résultat, sources, horodatage et limites.
// statut : 'fonctionnel' | 'démo' (fonctionne sur données fictives) | 'partiel' | 'indisponible'.
export function skillResult({ id, nom, statut, resultat = null, sources = [], limites = [], asOf = null, now = Date.now(), raison = null }) {
  return { id, nom, statut, resultat, sources, limites, horodatage: new Date(now).toISOString(), donneesAu: asOf, raison };
}

export function dataStatus(market) { return market.meta.kind === 'demo' ? 'démo' : 'fonctionnel'; }
export function sourcesOf(market) { return [market.meta.source]; }

/**
 * Vue « point dans le temps » d'un fournisseur : tout appel est borné au jour `day`.
 * Utilisée par la Time Machine pour garantir structurellement l'absence d'information future.
 */
export function pointInTime(market, day) {
  const clamp = (to) => (!to || to > day ? day : to);
  return {
    meta: { ...market.meta, label: `${market.meta.label} — rejeu au ${day}`, replayDay: day },
    instruments: market.instruments,
    instrument: market.instrument,
    benchmark: market.benchmark,
    lastDay: () => day,
    history: (s, o = {}) => market.history(s, { ...o, to: clamp(o.to) }),
    quote(symbol) {
      const b = market.history(symbol, { to: day }).at(-1);
      return b ? { symbol, price: b.c, ts: Date.parse(b.day + 'T17:35:00Z'), freshness: 'cloture', label: `Rejeu — clôture du ${b.day}`, source: market.meta.source.nom }
        : { symbol, price: null, ts: null, freshness: 'indisponible', label: 'Indisponible', source: market.meta.source.nom };
    },
    news: (o = {}) => market.news({ ...o, to: clamp(o.to) }).filter((n) => n.publishedAt <= Date.parse(day + 'T23:59:59Z')),
    events: (o = {}) => market.events({ ...o, knownAt: clamp(o.knownAt) }),
  };
}
