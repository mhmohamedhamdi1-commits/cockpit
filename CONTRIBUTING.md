# Finance / Finance Immo — façon de travailler

## Branches
| Branche | Rôle | Déployée sur |
|---|---|---|
| `main` | développement courant (intégration) | **DEV** : projet Supabase `cockpit-dev` + sites `finance-mh-dev` et `finance-immo-mh-dev` (.pages.dev) |
| `release` | ce qui est en production | **PROD** : projet Supabase `cockpit` + sites `finance-mh` et `finance-immo-mh` (.pages.dev) |
| `feature/…` | une évolution, fusionnée dans `main` par pull request | — |

Mise en production : pull request `main` → `release`, une fois les tests DEV au vert.

## Commandes
```bash
export PATH=~/.local/node/bin:$PATH
node --test tests/                                   # tests base, calculs, Excel (sans aucune base réelle)
COCKPIT_ENV=dev node tools/cloud/deploy.mjs supabase # base + fonctions sur DEV (les sites partent au `git push` : build Cloudflare Pages)
COCKPIT_ENV=dev COCKPIT_XLSX=… node tests/e2e-editions.mjs # tests de bout en bout sur DEV (comptes jetables)
node tools/cloud/deploy.mjs supabase                 # PROD : refusé hors de la branche release / avec des modifications non commitées
node tools/lint-undef.mjs                            # identifiants non définis / imports inutilisés dans app/js
node tools/cloud/backup-all.mjs <étiquette>          # sauvegarde complète (lecture seule) dans backups/, avant toute migration destructive
```
Secrets : uniquement dans `.env` (jamais commité) ou dans les secrets GitHub.

## Déploiement du site (Cloudflare Pages, build Git)
Chaque projet Pages est branché sur ce dépôt et exécute `node tools/cloud/pages-build.mjs` (sortie : `dist`).
Le script construit `app/` → `dist/` avec `config.js`, `sw.js` et `_headers` de l'environnement, et **échoue** si une variable manque
(plus jamais de `__SUPABASE_PUBLISHABLE_KEY__` en ligne). Variables publiques à régler dans Pages > Settings > Variables :
`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `VAPID_PUBLIC_KEY`, `BACKUP_URL`, **`EDITION`** (`perso` ou `immo`, obligatoire). Réglage : `tools/cloud/configure-pages.mjs`.
| Projet Pages | Branche de production | Base Supabase |
|---|---|---|
| `finance-mh-dev`, `finance-immo-mh-dev` | `main` | `cockpit-dev` |
| `finance-mh`, `finance-immo-mh` | `release` | `cockpit` (prod) |
Ne jamais commiter de clé secrète, de jeton API ni de `config.js` généré. Pas de `wrangler.toml` (il désactiverait les variables du tableau de bord).

## Sécurité du dépôt
`git config core.hooksPath tools/hooks` active les hooks anti-secrets (pre-commit, pre-push). Authentification Git : clé SSH de déploiement (`git@github-cockpit:…`), jamais de jeton dans l'URL du remote. Voir `SECURITY.md`.
