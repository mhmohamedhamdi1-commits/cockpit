# Finance et Finance Immo : deux applications, un seul compte

Décision du 4 décembre 2026 : seules **Finance** (perso) et **Finance Immo** sont conservées. Cockpit (application complète) et Finance Pro
(entreprise, bourse, impôt, objectifs, actualités, conseils) ont été supprimés : code, sites Cloudflare et données (sauvegardes complètes
faites avant, dans `backups/`, dossier ignoré par Git).

| | Finance (perso) | Finance Immo |
|---|---|---|
| Édition (`EDITION`) | `perso` | `immo` |
| Écrans | Accueil en tuiles, Reporting, Opérations, Importer un relevé, Patrimoine, Bourse, Automatismes, Paramètres | Accueil immobilier, Loyers, Reporting immobilier, Opérations, Automatismes, Paramètres |
| Activité | Perso | Immobilier |
| Adresses | finance-mh.pages.dev (dev : finance-mh-dev) | finance-immo-mh.pages.dev (dev : finance-immo-mh-dev) |

- **Un seul code** : l'édition est fixée au build (`EDITION=perso|immo`, `app/js/edition.js`) ; `tools/cloud/pages-build.mjs` refuse un build sans édition valide.
- **Même base Supabase**, même compte, même MFA. Les notifications sont rattachées à l'application qui a abonné l'appareil (`push_subscriptions.app` = `perso` | `immo`).
- **Inscriptions fermées** par défaut (`COCKPIT_SIGNUP_LOCKED=0` dans `.env` + `deploy.mjs auth` pour les rouvrir temporairement).
- Migration `0012_two_apps.sql` : supprime les données et tables des modules retirés ; elle est rejouée en dernier à chaque déploiement.
- Un ancien export Excel ou une ancienne sauvegarde contenant l'activité Entreprise est accepté : ces lignes sont simplement écartées.
