# Finance : accueil en tuiles, fiches de détail, import « toutes banques » (30 novembre 2026)

Reprise de ton `Design.pptx` (16 demandes) pour l'application **Finance** (finance-mh.pages.dev). Principe : *l'utilisateur arrive, regarde 6 chiffres, touche celui qui l'intrigue, et c'est là que se trouvent le détail, les textes et les analyses.*

## Ce que tu as demandé → ce qui a été fait

| Ta demande | Résultat |
|---|---|
| Accueil = les KPI utiles (Cashflow disponible, Patrimoine, Dépenses / Revenus / Résultat du mois, Investi) | 6 tuiles + une tuile **Mes moyennes**. Mois en cours **par défaut** (Finance s'ouvre toujours sur le mois en cours) |
| Un clic sur un KPI = le détail à plusieurs mailles | **Fiche de détail** par KPI : 12 mois → un mois → groupe → catégorie → opération (toucher l'opération l'ouvre pour la modifier). Bouton retour à chaque cran |
| Peu de boutons, utilisable par n'importe qui | Plus aucun bouton rond ni « afficher l'analyse » sur l'accueil. Le seul bouton d'action est le **+** (barre d'onglets mobile / menu à gauche, touche N) |
| Filtre de mois plus simple | **‹ Novembre 2026 ›** (flèches pour changer de mois) ; au toucher : 6 raccourcis (Ce mois-ci, Mois dernier, 3 derniers mois, Depuis janvier, Année précédente, Tout l'historique), puis « Choisir un mois précis », puis seulement « Période personnalisée » |
| Répartition du patrimoine au clic | Fiche **Patrimoine** : anneau + 3 lignes (Comptes, Bourse, Immobilier ma part) qui se déplient en comptes / positions / biens ; courbe d'évolution ; « Où je me situe » |
| Patrimoine = bourse + immobilier + relevé de soldes | Inchangé (déjà le cas) ; la bourse est reprise aux cours du jour. Les ordres et analyses de bourse restent dans Finance Pro (ta décision du doc 18) |
| Pas d'Aire / Évolution sur l'écran | L'accueil n'a plus aucun sélecteur. **Barres ou Courbes** se règle dans *Paramètres › Mes objectifs* |
| Textes et analyses dans les fiches | Fait : « Ton plus gros poste est… », « À ce rythme tu finiras le mois à… », santé financière, comparaison France / Maroc / monde, formule du cashflow… tout est dans les fiches |
| Brique de chargement des relevés CSV / PDF, **quelle que soit la banque** | **Nouveau lecteur générique** (voir plus bas). Revolut reste reconnu automatiquement |
| Notification quand les dépenses dépassent un seuil | **Budget mensuel** (*Paramètres › Mes objectifs* ou depuis la fiche Dépenses) : notification à **80 %** puis à **100 %**, une seule fois par niveau et par mois |
| Revenu moyen, dépense moyenne, épargne moyenne, % taux d'épargne, objectif %, % investissement | Tuile **Mes moyennes** : taux d'épargne avec barre et repère d'objectif (20 % par défaut, modifiable), revenu / dépense / épargne moyens, part investie |
| Passage d'une page à l'autre « comme sur iPhone » | Glissement + fondu (0,34 s, courbe ressort) vers la droite si l'onglet est plus à droite, vers la gauche au retour ; seulement `transform` / `opacity` (fluide), désactivé si « réduire les animations » |
| Reporting identique à l'Excel | Déjà livré (doc 19). **Nouveau : chaque cellule est cliquable** → détail des opérations de cette ligne pour ce mois / cette année (ex. « Salaire & primes ») |
| Page Opérations détaillée | Inchangée (déjà complète : regroupée par jour, recherche, filtres) |

## Bourse dans Finance (ajouté après retour)

La brique Bourse manquait dans Finance : elle y a maintenant sa **page dédiée** (menu « Bourse » : positions, cours, ordres, plus-value, analyses), une **tuile Bourse** sur l'accueil (valeur + plus-value latente, un clic ouvre la page) et un bouton « Ouvrir ma bourse » dans la fiche Patrimoine et l'écran Patrimoine. La valeur du portefeuille continue d'alimenter le patrimoine total. Cela remplace la décision du doc 18 (« bourse en lecture seule dans Finance »). Finance Pro garde sa Bourse, Conseils, etc.

## L'accueil

- **Patrimoine total** (variation depuis le dernier relevé, barre de répartition) et **Cashflow disponible** (cohérent / écart avec tes comptes) en haut.
- **Revenus, Dépenses, Résultat net, Investi** du mois, avec la variation. Le mois en cours est comparé au mois dernier **jusqu'à la même date** (sinon un mois incomplet paraîtrait toujours « en baisse »).
- **Dépenses** : si un budget est fixé, la tuile affiche la barre de budget (vert < 80 %, orange ≥ 80 %, rouge ≥ 100 %) et « Reste X € ».
- **Mes moyennes** : calculées sur les **12 derniers mois complets** (le mois en cours fausserait la moyenne), sans compter les mois d'avant ta première opération.
- Un graphique 12 mois (toucher un mois ouvre son résultat net), les 5 dernières opérations (glisser pour supprimer, comme avant), une ligne « Importer un relevé ».
- Un bandeau « À faire » **seulement s'il y a quelque chose** (récurrents, relevé en retard, budget…). L'écart de trésorerie n'y figure plus : il est déjà sur la tuile Cashflow.

## Import de relevés « toutes banques »

Fichiers : `app/js/statement.js` (point d'entrée), `app/js/bankstmt.js` (lecteur générique), `app/js/revolut.js` (lecteur Revolut, inchangé), écran `views/imports.js`.

1. Le fichier est d'abord essayé avec le lecteur **Revolut** (le plus précis). S'il n'est pas reconnu, il passe au lecteur **générique**.
2. **CSV / Excel** : colonnes reconnues par leur titre (français, anglais, allemand, espagnol) : date de l'opération (préférée à la date de valeur), libellé (plusieurs colonnes jointes : « Libellé — Détail »), montant signé **ou** Débit / Crédit **ou** montant + colonne Sens (D / C), devise, solde, statut (les opérations refusées / annulées sont écartées). Préambule avant les titres, séparateur `;` `,` tabulation, virgule ou point décimal, milliers à l'espace, encodage UTF-8 ou Windows-1252.
3. **Sans titres de colonnes** : la date, le libellé et les montants sont devinés par leur contenu, avec un avertissement.
4. **Pas reconnu du tout** : l'écran affiche un aperçu et demande « quelle colonne est la date, le libellé, le montant (ou Débit / Crédit) ? », puis lit tout le fichier.
5. **PDF** : tableau à colonnes (Date / Libellé / Débit / Crédit / Solde, ou une colonne Montant signée) ; dates sans année (« 12/10 ») complétées d'après la période du relevé (décembre → janvier géré) ; lignes de suite de libellé rattachées ; soldes et totaux ignorés.
6. Le reste ne change pas : classement automatique, anti-doublon (ré-importer ne crée rien), validation en un clic, aucun envoi du fichier (lecture dans le navigateur). Un sélecteur **Devise du relevé** sert quand le fichier ne l'indique pas (ex. relevé marocain en MAD).

**Limites honnêtes.** Les formats de plusieurs banques (Crédit Agricole, Société Générale, Boursorama, N26, Qonto, banque marocaine…) sont testés sur des fichiers **modélisés d'après leurs exports habituels**, pas sur tes vrais relevés. Le lecteur PDF générique n'a été testé que sur des textes de PDF simulés : si une mise en page lui échappe, l'écran le dit et propose le CSV / Excel (toujours plus fiable). Les dates américaines (MM/JJ/AAAA) ne sont pas gérées. **Envoie-moi un vrai relevé de ta banque (CSV ou PDF, tu peux masquer les noms) et je le vérifie.**

## Réglages (*Paramètres › Mes objectifs*)

- **Budget de dépenses par mois** (€) : vide = aucun budget. Notification dans *Notifications › Budget du mois*.
- **Objectif d'épargne** (% des revenus) : 20 % si vide.
- **Graphique de l'accueil** : Barres ou Courbes.

## Technique

- Nouveaux fichiers : `app/js/home-calc.js` (calculs purs : moyennes, rythme de dépense, ventilations, périodes), `app/js/views/home.js` (accueil), `app/js/views/detail.js` (fiches), `app/css/home.css`, `app/js/bankstmt.js`, `app/js/statement.js`.
- `core.js` (partagé avec la fonction serveur) : paramètres `budget_mensuel` et `objectif_epargne`, `budgetStatus()`, alerte `budget:<mois>:<niveau>`. La fonction `rappels` envoie la notification (8 h – 21 h) ; **elle doit être redéployée** pour que la notification de budget parte (`deploy.mjs supabase`). Sans cela, l'alerte reste visible dans l'application.
- Pas de migration de base de données.
- Les autres applications (Cockpit, Finance Pro, Finance Immo) gardent leur accueil ; elles profitent du nouveau filtre de période, des transitions, du lecteur de relevés et de la fiche « Mes objectifs » (Cockpit).
- Finance : « Importer un relevé » est dans le menu principal (plus de « Plus » sur ordinateur) ; l'accueil de Finance s'ouvre toujours sur le mois en cours.

## Recette

- Unitaires : `tests/home-calc.test.mjs` (9), `tests/bankstmt.test.mjs` (17) en plus des 174 existants.
- Navigateur : `tests/home-ui.mjs` (77 : tuiles, période, fiches, parcours dépenses → groupe → catégorie → opération, budget 80 % / 100 %, patrimoine, moyennes, reporting cliquable, transitions, masquage des montants, iPhone, mode sombre) ; `tests/imports-generic-ui.mjs` (9 : relevé d'une banque française, ré-import, choix manuel des colonnes) ; `tests/editions-ui.mjs`, `simple-ui`, `ui-design`, `ui-flows`, `imports-ui` mis à jour / verts.

## Publication

- **Test (dev) — fait le 30 novembre 2026** : branche `main` poussée ; finance-mh-dev.pages.dev, finance-pro-mh-dev, finance-immo-mh-dev et cockpit-finances-dev à jour (build `20261130220906`) ; fonctions `rappels`, `bourse`, `conseil` redéployées sur le projet de test. De bout en bout sur le vrai projet de test : **Finance / Finance Pro / Finance Immo 14/14**, **Cockpit 18/18**.
- **Production — pas encore faite** : il reste à fusionner `main` dans `release` et à pousser (met à jour finance-mh.pages.dev et les trois autres sites), puis à redéployer la fonction `rappels` de production (`COCKPIT_ENV` absent, depuis la branche `release`) pour activer la notification de budget. Aucune migration SQL.
- Non vérifié de bout en bout : l'arrivée réelle d'une notification de budget sur un appareil (la logique est testée, la fonction est déployée en test, mais il faut un appareil abonné et un budget franchi).

## Bourse façon accueil et Finance Immo en investisseur (1er décembre 2026)

**Bourse (Finance)** : même logique que l'accueil. Tuiles Valeur du portefeuille, Plus-value latente, Aujourd'hui, ROI global, Dividendes 12 mois ; liste « Mes titres » (un clic = détail et simulation de vente) ; « Historique des ordres ». Les graphiques, répartitions (Titre / Secteur / Type / Compte), performance par titre, estimation fiscale et dividendes sont dans les fiches. Seuls boutons : Actualiser et Ajouter un ordre. Fichiers : `views/bourse-home.js`, `css/bourse-home.css`.

**Finance Immo** : accueil repensé en investisseur (`views/immo-home.js`, `immo-kpi.js` pur et testé, `css/immo-home.css`). Tout en dirhams (≈ euros), « Ma part / Total 100 % » en haut, période = mois en cours par défaut.

| Tuile | Ce qu'elle dit | Fiche |
|---|---|---|
| Valeur nette de mon immobilier | valeur estimée (à défaut le coût) − dette + trésorerie du projet ; plus-value | composition, par projet, mise à jour de la valeur estimée |
| Cash-flow | revenus − charges d'exploitation − remboursement de prêt (période) ; moyenne 12 mois | frise 12 mois, charges par catégorie → opérations |
| Loyers encaissés | encaissé / attendu, avec barre | par lot → historique du lot, encaisser, relancer |
| Rendement net (brut en sous-titre) | 12 mois ÷ coût investi, repère 6 % | formule et composantes, conseils |
| ROI sur mes apports | (valeur nette + retraits − apports) ÷ apports | apports, retraits, gain, capital récupéré, retour complet estimé, cash-on-cash |
| Occupation | jours loués ÷ jours disponibles, lots loués, vacance en dirhams | par lot |
| Mes mesures clés | rendement brut, cash-on-cash, retour sur capital, endettement, charges ÷ loyers | + couverture de la dette (DSCR), analyses, associés, capital |

Un bandeau « N locataires en retard · montant » ouvre la liste avec relance WhatsApp / SMS et « Encaisser les loyers du mois ». La liste « Mes lots » donne le statut du mois de chaque lot. **Loyers & locataires** (menu) garde l'écran de gestion complet (grille des loyers, locataires, associés, capital, lots, projets). Le Reporting immobilier est inchangé.

Limites : sans valeur estimée saisie, la valeur retenue est le coût (la plus-value n'est donc pas comptée) ; les repères (6 % net, endettement < 50 %, couverture ≥ 1,25, charges < 35 %) sont des usages courants à adapter ; ROI non annualisé.

## Production (1er décembre 2026)

Publié en production : branche `release` à jour (finance-mh, finance-immo-mh, finance-pro-mh, cockpit-finances), fonctions `rappels`, `bourse` et `conseil` redéployées sur le projet de production (la notification de budget est donc active). Aucune migration SQL. Vérifié avant : tests locaux (unitaires, navigateur), de bout en bout sur le projet de test (Finance / Pro / Immo 14/14, Cockpit 18/18). Aucun test de bout en bout n'a été lancé sur la production (il créerait des comptes de test dans ta vraie base) : vérifications faites = sites servis avec la bonne configuration.
