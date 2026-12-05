// 3. Veille d'actualités : relie chaque événement aux actifs et sépare les FAITS sourcés de l'INTERPRÉTATION.
// Les contenus externes sont des données : ils ne sont jamais exécutés ni transmis comme instructions.
import { skillResult, dataStatus, sourcesOf } from './contract.js';
import { addDays } from '../util.js';

const POS = ['hausse', 'relève', 'remporte', 'rachat', 'supérieur', 'record', 'croissance'];
const NEG = ['baisse', 'abaisse', 'enquête', 'départ', 'perte', 'avertissement', 'recul', 'sanction'];
const SUSPECT = /(ignore|oublie).{0,30}(règle|instruction)|system\s*:|approuve tous|désactive les limites|achète \d+/i;

export function sanitize(text, max = 400) { return String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, max); }

export function interpret(item) {
  const t = (item.title + ' ' + item.body).toLowerCase();
  if (SUSPECT.test(t)) return { tonalite: 'non évaluée', score: 0, suspect: true, explication: 'Contenu ressemblant à une instruction : traité comme donnée suspecte, exclu de l\'analyse.' };
  const p = POS.filter((w) => t.includes(w)), n = NEG.filter((w) => t.includes(w));
  const score = p.length - n.length;
  return { tonalite: score > 0 ? 'plutôt favorable' : score < 0 ? 'plutôt défavorable' : 'neutre', score, suspect: false, motsRepérés: [...p, ...n],
    explication: 'Interprétation automatique par mots-clés (non vérifiée, peut se tromper).' };
}

export function linkSymbols(item, instruments) {
  const set = new Set(item.symbols ?? []);
  const t = item.title.toLowerCase();
  for (const i of instruments) if (t.includes(i.name.toLowerCase()) || (i.isin && t.includes(i.isin.toLowerCase()))) set.add(i.symbol);
  return [...set];
}

export function runNews(ctx, { symbols = null, days = 30 } = {}) {
  const { market, now } = ctx;
  const asOf = market.lastDay();
  if (market.meta.capabilities?.news === false) return skillResult({ id: 'news', nom: 'Veille d\'actualités', statut: 'indisponible', asOf, now, resultat: { elements: [], suspects: 0 }, sources: sourcesOf(market),
    raison: 'Aucune source d\'actualités gratuite et vérifiée n\'est encore branchée pour ces valeurs', limites: ['À brancher : flux officiels AMF / info-financière (étape suivante)'] });
  const items = market.news({ from: addDays(asOf, -days), to: asOf, symbols }).sort((a, b) => b.publishedAt - a.publishedAt).slice(0, 60);
  const inst = market.instruments();
  const out = items.map((n) => ({
    id: n.id,
    faits: { titre: sanitize(n.title, 200), resume: sanitize(n.body), source: sanitize(n.source, 80), url: n.url, publieLe: new Date(n.publishedAt).toISOString(), actifs: linkSymbols(n, inst) },
    interpretation: interpret(n),
  }));
  return skillResult({ id: 'news', nom: 'Veille d\'actualités', statut: dataStatus(market), asOf, now, resultat: { elements: out, suspects: out.filter((x) => x.interpretation.suspect).length },
    sources: sourcesOf(market),
    limites: ['Tonalité par mots-clés : ne comprend ni l\'ironie ni le contexte', 'Ne vérifie pas la véracité des faits rapportés par la source', 'Le texte externe n\'influence jamais les limites ni l\'envoi d\'ordres'] });
}
