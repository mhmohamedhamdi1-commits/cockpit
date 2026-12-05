// 9. Time Machine — rejeu historique : reconstitue ce qui était observable à une date donnée.
// Toutes les analyses passent par pointInTime() : les appels aux données sont bornés à cette date.
import { skillResult, pointInTime, sourcesOf } from './contract.js';
import { runScanner } from './scanner.js';
import { runChart } from './chart.js';
import { runRegime } from './regime.js';
import { runTiming } from './timing.js';
import { runNews } from './news.js';
import { runCalendar } from './calendar.js';
import { round2 } from '../util.js';

export function replay(market, { day, symbol, now = Date.now(), afterDays = 20 }) {
  const pit = pointInTime(market, day);
  const ctx = { market: pit, now };
  const observable = {
    scanner: runScanner(ctx).resultat.lignes.find((l) => l.symbol === symbol) ?? null,
    graphique: runChart(ctx, symbol).resultat,
    contexte: runRegime(ctx, symbol).resultat,
    timing: runTiming(ctx, symbol).resultat,
    actualites: runNews(ctx, { symbols: [symbol], days: 14 }).resultat.elements,
    calendrier: runCalendar(ctx, { symbols: [symbol], horizonDays: 21 }).resultat.evenements,
  };
  if (observable.graphique) { delete observable.graphique.serie; delete observable.graphique.mm; }
  // Ce qui s'est passé ENSUITE : calculé séparément, jamais injecté dans l'analyse ci-dessus.
  const fut = market.history(symbol, { from: day }).filter((b) => b.day > day).slice(0, afterDays);
  const base = pit.history(symbol).at(-1);
  const ensuite = fut.length && base ? { avertissement: 'Information NON disponible à la date du rejeu, affichée pour évaluation a posteriori uniquement', seances: fut.length, jusquAu: fut.at(-1).day, variationPct: round2((fut.at(-1).c / base.c - 1) * 100), plusHaut: Math.max(...fut.map((b) => b.h)), plusBas: Math.min(...fut.map((b) => b.l)) } : null;
  return { date: day, symbol, observable, ensuite, donneesMaxUtilisees: pit.history(symbol).at(-1)?.day ?? null };
}

export function runReplay(ctx, args) {
  const r = replay(ctx.market, { ...args, now: ctx.now });
  return skillResult({ id: 'replay', nom: 'Time Machine — rejeu historique', statut: ctx.market.meta.kind === 'demo' ? 'démo' : 'fonctionnel', asOf: args.day, now: ctx.now, resultat: r,
    sources: sourcesOf(ctx.market),
    limites: ['Les actualités et événements sont filtrés par date de publication/annonce connue', 'Les révisions de données a posteriori par la source ne sont pas reconstituées'] });
}
