# Cashflow estimé (Provision) et cashflow cible

## Les deux cashflows
- **Cashflow** (inchangé) : formule de l'Excel, uniquement les opérations Perso datées jusqu'à aujourd'hui. Les opérations futures ne comptent pas, même saisies.
- **Cashflow estimé (Provision)** (`core.cashflowProvision`) : le calculé d'aujourd'hui + toutes les opérations Perso datées dans le futur (revenus +, dépenses / investissements / impôts −). C'est « mon vrai cashflow si tout se passe comme prévu ».

## Cashflow cible (`core.cashTarget`, paramètre `cashflow_cible`)
Le seuil à garder en poche. Comparé au cashflow **calculé (réel)** : « Seuil atteint (+X) » ou « Il manque X pour remplir tes poches ». Réglable depuis la fiche (1, 2 ou 3 mois de dépenses proposés) ou Paramètres › Mes objectifs. Sans cible : seul le passage sous zéro est surveillé.

## Anticiper : « ça tiendra ? »
La provision est déroulée jour par jour : point bas, premier passage sous la cible, sous zéro, marge (ce qu'on peut encore dépenser) et besoin (ce qu'il faut remettre en poche).
- **Tuile accueil** « Cashflow estimé (Provision) » : verte (marge), orange (sous la cible le …), rouge (sous zéro le …).
- **Fiche** : verdict en une phrase, graphique en escalier (zéro, cible, point bas), prochains mouvements avec le solde après chacun.
- **Formulaire d'opération** : dès qu'on saisit une dépense/revenu daté dans le futur (ou une dépense du jour qui fait basculer), un bandeau dit tout de suite « Ça passe » / « Tu passeras sous ta cible le … » / « Ton cashflow passera à −X le … ».
- **Alerte « À faire » + notification push** (`projection:<date>:<niveau>`, réglage « Cashflow prévu ») : seulement quand une opération à venir fait chuter le cashflow.

La fonction `rappels` doit être redéployée pour que la notification push parte (l'alerte dans l'app marche sans).
Tests : `tests/provision.test.mjs`, `tests/provision-ui.mjs`.

## Vrais chiffres uniquement
Revenus, dépenses, résultat net, investi, budget du mois, moyennes, graphique, dernières opérations et Reporting (Perso) ne comptent que les opérations datées jusqu'à aujourd'hui (`txs({ real: true })`). Les opérations futures n'entrent QUE dans le Cashflow estimé (Provision). Elles restent visibles dans Opérations.
