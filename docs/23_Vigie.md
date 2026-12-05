# 23 — Brique « Vigie » dans Finance (aide à la décision bourse)

**But.** Vigie propose des achats, des ventes, des allègements et des rachats argumentés. L'utilisateur accepte ou refuse. **Il passe lui-même l'ordre chez son courtier**, puis saisit l'exécution réelle. Vigie suit alors la position et propose la suite. **Aucun lien avec un courtier, aucun ordre transmis.**

**Indépendance.** Vigie a ses propres tables `vigie_*`. Elle ne lit ni n'écrit aucune donnée de Finance : opérations, patrimoine, page Bourse (`ordres`, `cours`). Elle n'utilise pas le moteur de synchro (`state.js` / `apply_ops`). Ses données ne figurent pas dans l'export Excel ni dans la restauration de Finance ; la brique a son propre export CSV.

## Architecture
| Élément | Fichier |
|---|---|
| Écran (onglets À décider, Synthèse, Positions, Opérations, Analyse, Réglages) | `app/js/views/vigie.js`, `app/css/vigie.css` |
| Lecture des données, calculs dans le navigateur | `app/js/vigie/store.js` |
| Modules purs partagés navigateur et serveur (12 modules d'analyse, registre, frais, règles) | `app/js/vigie/{skills/*,ledger,fees,config,util,market,av,orders-core}.js` |
| Écritures et règles côté serveur (seul chemin d'écriture) | `supabase/functions/vigie/index.ts` |
| Tables, droits (lecture de ses lignes en aal2, aucune écriture client), tâche planifiée | `supabase/migrations/0014_vigie.sql` |

- **Cours** : Alpha Vantage, offre gratuite. Uniquement des **clôtures** de la Bourse de Paris (`.PAR`), environ 100 séances au départ, puis un cache qui s'allonge chaque jour.
  - Budget de 25 requêtes par jour, partagé entre dev, prod et Vigie locale ; arrêt dès qu'Alpha Vantage signale la limite.
  - Clé `VIGIE_AV_KEY` uniquement côté serveur. Elle est poussée par `deploy.mjs` depuis `~/.config/vigie/secrets.json`, fichier en droits 600.
- **Tâche planifiée** `vigie-cloture` : du lundi au vendredi à 17 h 25 UTC. Elle met à jour les cours, expire les propositions et crée les propositions du jour. Elle n'émet jamais d'ordre.
- **Acceptation** : contrôles côté serveur sur l'empreinte de la version affichée, l'expiration (fin de la séance suivante), le retard des cours (une séance au plus), la variation de prix, le risque (liquidités réservées comprises) et la pause. Une mise à jour conditionnelle garantit qu'un double clic ne produit qu'une seule acceptation.

## Tests
- `node --test tests/` : `vigie-core.test.mjs` (modules purs) et `vigie-db.test.mjs` (droits PGlite).
- `node tests/vigie-ui.mjs` : interface avec la fausse API.
- `COCKPIT_ENV=dev node tests/e2e-vigie.mjs` : vraie base dev, compte jetable, instrument fictif, sans appel à Alpha Vantage.
- `node tests/e2e-vigie.mjs --prod-readonly` : prod, sans aucune écriture.

## Limites
Valeurs en euros seulement. Pas d'actualités ni de calendrier réels. Historique court au départ : moyenne 200 jours et backtest indisponibles sur données réelles. Pas de notifications. Les règles de décision sont simples et transparentes, et ne promettent aucun rendement.
