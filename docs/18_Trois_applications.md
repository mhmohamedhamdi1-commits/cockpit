# Finance, Finance Pro et Cockpit : trois applications, un seul compte (29 novembre 2026)

## Ce que tu as décidé

| Question | Ta réponse |
|---|---|
| Architecture | 2 nouvelles apps, **même compte, mêmes données** (deux icônes, deux adresses) |
| App actuelle | **Garder les 3** : Cockpit reste l'application complète, en **affichage complet** par défaut |
| Bourse | Valeur et positions **en lecture dans Finance** ; ordres, analyses et conseils dans Finance Pro |
| Immobilier dans Finance | Ta part comptée dans le patrimoine, en lecture ; loyers, locataires et associés dans Finance Pro. Les retraits ne sont des revenus perso que si tu les saisis dans Finance |
| Impôt et Objectifs | Dans **Finance Pro** |
| Notifications | **Chacune les siennes** |
| Affichage | Finance **simple**, Finance Pro **complet** (bascule possible dans les deux) |
| Imports et automatismes | Dans **Finance** (imports et récurrents perso) ; récurrents immobilier / entreprise dans Finance Pro |
| Noms | **Finance** et **Finance Pro**, même design, symbole différent (porte-monnaie / mallette), logo noir |
| Périmètre de Finance | **Perso uniquement + patrimoine** |
| Adresses | finance-mh.pages.dev et finance-pro-mh.pages.dev (dev : finance-mh-dev, finance-pro-mh-dev) |
| Patrimoine dans Finance Pro | Oui, en lecture seule |

## Contenu de chaque application

| | Finance (perso) | Finance Pro (projets) | Cockpit (complète) |
|---|---|---|---|
| Menu | Accueil, Opérations, Patrimoine, Automatismes, Paramètres (+ « À valider » quand un import attend) | Accueil, Immobilier, Entreprise, Bourse, Conseils ; « Plus » : Opérations, Impôt, Objectifs, Actualités, Patrimoine, Automatismes, Paramètres | Tout |
| Accueil | Patrimoine total + cashflow disponible, Revenus / Dépenses / Résultat, **brique cashflow perso** (formule Excel), À faire, graphique, où part l'argent, revenus par source, dernières opérations | Patrimoine global, tuiles Immobilier (loyers du mois, occupation, retards), Entreprise (CA, à encaisser, factures à envoyer), Bourse (valeur, jour, latent), À faire + conseil du moment, actualités pour toi | Tableau de bord complet avec le **bouton Tout / Perso / Entreprise / Immobilier / Bourse** |
| Opérations | Perso uniquement | Immobilier + Entreprise (bouton Tout / Entreprise / Immobilier) | Toutes |
| Saisie | Perso (pas de choix d'activité) | Entreprise ou Immobilier | Toutes |
| Patrimoine | Relevés de soldes, comptes, **bourse en lecture** | Lecture seule | Complet |
| Notifications | Saisie, relevé de fin de mois, écart de trésorerie, imports, récurrents perso | Loyers, électricité, factures, jours travaillés, URSSAF / déclarations, provisions, briefing, récurrents des projets, échéances fiscales | Toutes |

## Technique

- **Un seul code** : l'édition est fixée au moment du build (variable `EDITION` = `full` | `perso` | `pro`, `app/js/edition.js`). Le nom, les icônes, le manifeste, le menu, les écrans et les activités changent ; les calculs et les KPI sont les mêmes partout.
- **Même base Supabase**, même compte, même MFA. Chaque application est une adresse différente : la session et Face ID se configurent **une fois par application**.
- **Notifications** : chaque appareil abonné est rattaché à son application (`push_subscriptions.app`, migration 0010). La fonction `rappels` envoie à chaque application ses notifications ; Cockpit reçoit tout. Les abonnements existants restent rattachés à Cockpit.
- **Récurrents** : la génération accepte un filtre par activité (Finance → Perso, Finance Pro → Immobilier + Entreprise).
- **Sécurité** : les trois adresses sont autorisées dans les fonctions serveur (CORS), l'authentification (liens) et le service de sauvegarde.
- Publication : `tools/cloud/create-editions.mjs` crée les projets Cloudflare Pages (même dépôt Git, mêmes variables + `EDITION`). Icônes : `tools/make-icons.mjs`.

## Recette

- `tests/editions-ui.mjs` : 51/51. Couvre Finance, Finance Pro et Cockpit sur ordinateur et iPhone : noms, icônes, menus, écrans, activités, accueil, patrimoine, récurrents et notifications.
- `tests/simple-ui.mjs` : 36/36. Suites existantes vertes : opérations 61, design 90, conseils 67, glisser pour supprimer 29, verrouillage 15, actualités 22, impôt, entreprise, imports. 174 tests unitaires.
- De bout en bout sur Cockpit : 18/18 en dev et en production.
- De bout en bout sur **Finance et Finance Pro publiées** (`tests/e2e-editions.mjs`) : **11/11 en dev et en production**. Couvre la connexion, l'accueil, les activités, une saisie dans chaque app visible dans Cockpit et pas dans l'autre app, les fonctions serveur et les sauvegardes depuis les nouvelles adresses, l'iPhone et le rattachement des notifications.

## Adresses

| Application | Production | Développement |
|---|---|---|
| Finance | https://finance-mh.pages.dev | https://finance-mh-dev.pages.dev |
| Finance Pro | https://finance-pro-mh.pages.dev | https://finance-pro-mh-dev.pages.dev |
| Cockpit | https://cockpit-finances.pages.dev | https://cockpit-finances-dev.pages.dev |

Les projets Cloudflare Pages suivent le même dépôt Git : `main` met à jour les trois apps dev, `release` les trois apps de production.
