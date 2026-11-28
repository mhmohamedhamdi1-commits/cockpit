# Cockpit — Affichage simple (29 novembre 2026)

Suite au retour d'un testeur : l'application était trop chargée, avec beaucoup d'informations et de boutons. Elle s'ouvre maintenant en **affichage simple** : l'essentiel d'abord, le détail à la demande. Rien n'a été supprimé : l'**affichage complet** se remet d'un clic (Paramètres → Apparence → Affichage, ou menu du compte en bas à gauche).

## Ce qui change

| Avant | Maintenant (simple) |
|---|---|
| 13 entrées dans le menu | **5 sections** : Accueil, Opérations, Immobilier, Patrimoine, Conseils. Le reste est sous **Plus** (Bourse, Entreprise, Impôt, Objectifs, Actualités, Automatismes, Paramètres). « À valider » apparaît seul quand un import attend une validation. |
| Pied du menu : synchro, Excel, thème, langue, devise, e-mail, déconnexion | **Un seul bouton « compte »** : synchroniser, exporter en Excel, mode sombre, affichage simple / complet, langue, devise, paramètres, déconnexion. |
| Accueil : environ 13 blocs (contrôle de trésorerie détaillé, santé avec 18 indicateurs, comparaisons, suivi mensuel…) | **5 blocs** : patrimoine + cashflow disponible (avec « cohérent » ou « écart », un clic ouvre le contrôle détaillé) ; Revenus / Dépenses / Résultat ; **À faire** (écart de trésorerie, loyers, factures, rappels, conseil du moment) ; un graphique et « Où part l'argent » ; les 5 dernières opérations. Le reste est sous « Afficher l'analyse détaillée ». |
| Boutons « agrandir » et « replier » sur chaque carte | Plus de bouton « replier ». « Agrandir » ne reste que sur les grands tableaux, visible au survol sur ordinateur et absent sur iPhone. |
| Filtre d'activité en haut de chaque écran | Accueil : vue d'ensemble. Opérations : recherche + **Tout / Dépenses / Revenus** ; activité, catégorie et nature derrière le bouton **Filtres**, avec le nombre de filtres actifs. |
| Opérations : tableau à 6 colonnes | Liste façon application bancaire, **regroupée par jour** (« Aujourd'hui », « Hier », « Vendredi 27 novembre »), une ligne = icône, libellé, catégorie, montant. Glisser pour supprimer fonctionne toujours. |
| Immobilier : associés, capital récupéré, chiffres du projet et analyses affichés d'emblée | **Loyers et locataires d'abord** ; le reste sous « Afficher le détail ». |
| Bourse, Patrimoine, Paramètres | Chiffres clés et positions / comptes d'abord ; analyses et réglages avancés repliés. |
| Sous-titres explicatifs sous chaque titre d'écran | Retirés en affichage simple. |

## Recette

- Nouveau scénario `tests/simple-ui.mjs` : 36/36 (ordinateur, iPhone, mode sombre, bascule simple ↔ complet).
- Les scénarios existants tournent en affichage complet : opérations 61/61, design 90/90, recommandations 67/67, glisser pour supprimer 29/29, verrouillage 15/15, actualités 22/22, impôt, entreprise et imports verts. Tests unitaires : 174 réussis, 0 échec.
- De bout en bout sur la vraie base, **en affichage simple**, comme l'utilisateur : 18/18.
