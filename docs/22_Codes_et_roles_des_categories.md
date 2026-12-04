# Codes et rôles des catégories

**Principe** : un libellé n'est qu'un affichage. Chaque catégorie a un **code** immuable et, au besoin, un **rôle** qui dit à quoi elle sert dans les calculs.
Tu peux renommer « Loyer » en « Loyers perçus », « La bourse » en « Mes placements » : les chiffres ne bougent pas.

## Ce qui est stocké
| Où | Colonne | Rôle |
|---|---|---|
| `categories` | `code` (ex. `immo.rev.loyer`, `perso.dep.courses`) | identifiant immuable, unique par compte, généré à la création (jamais re-dérivé du libellé) |
| `categories` | `role` | `null` = pas de rôle (ou valeur par défaut à la création), `''` = aucun, sinon un rôle de `app/js/roles.js` |
| `tx`, `recurring`, `import_lignes` | `categorie_code` | lien vers la catégorie |
| `tx`, `recurring`, `import_lignes` | `categorie` | **copie** du libellé, maintenue par le serveur (projets partagés, anciens appareils, Excel) |

Un déclencheur SQL garde code et libellé cohérents : saisie par libellé → le code est retrouvé ; saisie par code → le libellé est recopié.
Renommer une catégorie (Paramètres › Catégories) modifie **une** ligne et recopie le nouveau libellé sur les lignes liées (migration `0013`).

## Les rôles (`app/js/roles.js`, copie SQL `ck_default_role`)
- **Perso** : `invest` (placements / projets, déduits du cashflow), `impot`, `logement`, `exceptionnel`, `ajustement`, `rev_travail`, `rev_immo`, `rev_bourse`, `rev_ecommerce`, `rev_football`.
- **Immobilier** : `loyer`, `charges_refact`, `eau_elec`, `pret`, `remb_pret`, `apport`, `distribution`, `caution_in`, `caution_out`.

Les formules (cashflow, Reporting, santé financière, rendement, loyers, dette, associés, rappel d'électricité) testent `roleOf(t)` : `core.buildIndex` pose `t.role`
sur chaque opération (lien par code, repli sur (activité, sens, libellé) pour une ligne ancienne). Seules **deux** tables de noms subsistent, et uniquement pour les valeurs
**par défaut** d'une catégorie qu'on CRÉE : `defaultRole` (JS) et `ck_default_role` (SQL), vérifiées identiques par `tests/category-codes.test.mjs`.

## Autres automatismes
- Classement des relevés bancaires : les mots-clés désignent les catégories de base **par code** (`baseCode`), donc renommer ne casse pas le classement.
- « Ajustement de trésorerie », encaissement des loyers : la catégorie est cherchée par rôle ; si elle n'existe pas elle est créée avec un code fixe.

## Hors périmètre (valeurs figées)
Les autres listes (sens Revenu/Dépense, nature, activité, statut, fréquence, `Oui/Non`) restent des valeurs fixes dont le texte sert aussi à l'affichage ; les passer en codes
neutres demanderait de toucher ~300 comparaisons, des contraintes SQL et l'i18n.
