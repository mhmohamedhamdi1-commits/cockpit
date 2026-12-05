# Finance Immo — gestion locative complète

Finance Immo reprend les **fonctionnalités et les flux** d'un logiciel de gestion locative : barre latérale, baux, échéances, encaissements, documents, relances, révision et régularisation. Le modèle **projet (immeuble) → lot → quote-part %** est conservé. La marque, les textes et les visuels restent ceux de Finance.

## Navigation
- **Barre latérale** : Bureau · Biens · Locations · Locataires · Finances · Documents · Outils · Paramètres.
- **Barre iPhone** : Bureau · Finances · + · Locations · Plus.
- L'ancien lien `#/loyers` redirige vers `#/finances`.

| Écran | Contenu |
|---|---|
| Bureau | Raccourcis, situation du mois (attendu, encaissé, impayés, occupation), alertes (retards, révision due, fin de bail, lot vacant), échéances à encaisser, puis les tuiles investisseur (valeur nette, cash-flow, rendement, ROI). |
| Biens | Immeubles → lots, propriétaires et quotes-parts, partage, comptes entre associés, capital récupéré, analyses. |
| Locations | Baux en cours, terminés et archivés. Actions : créer, modifier, réviser, facture, terminer (restitution de la caution), archiver. |
| Locataires | Fiche : coordonnées, garant, solde, 12 dernières échéances, documents, messages WhatsApp/SMS. |
| Finances | Onglets **Échéances** (mois par mois, encaissement simple ou groupé, avis, reçus, quittances, facture eau/élec) · Revenus et dépenses · **Relances** (rappel, relance, mise en demeure) · Dépôts de garantie · Bilan. |
| Documents | Archive numérotée de tous les documents émis, filtres, téléchargement groupé, renvoi. |
| Outils | Révision des loyers, régularisation des charges, électricité. |

## Données (migration `0016_immo_gestion.sql`)
- **Un bail est une ligne `tenants` enrichie.** Colonnes ajoutées : `email`, `type`, `periodicite`, `jour_paiement`, `lignes` (autres montants mensuels), `revision` (taux, fréquence), `statut`, `meta` (garant, révisions passées, échéances perdues, `chargesFixes`). Il n'y a eu aucune reprise de données à faire, et tous les calculs existants restent valables.
- **Table `documents`** :
  - le serveur attribue le numéro (préfixes AV, RE, QU, FA, RL, RV, RG, puis l'année et un compteur) ;
  - `payload` est une copie figée, pour que le PDF se régénère toujours à l'identique ;
  - `envois` est l'historique des envois.
- Les paiements restent des **opérations** Immobilier : rôle `loyer` pour le loyer, `charges_refact` pour les charges. Le champ `ref` vaut `ECH…` ou `ECC…`.

## Charges : variables par défaut
Les charges réelles (eau, électricité, selon facture) varient chaque mois. Par défaut :
- elles sont **affichées** mais **ne bloquent pas** le statut du loyer ;
- le surplus d'un encaissement va aux charges du mois.

L'option du bail « Charges fixes comprises dans l'échéance » les intègre au montant dû. Un trop-perçu est alors reporté sur le mois suivant.

Contrôle sans écriture sur la sauvegarde de prod du 05/12/2026 : 95 échéances, **0 écart** avec l'ancien calcul payé / non payé.

## Documents PDF bilingues (français + arabe)
- `immo-docs.js` produit le contenu, `doc-render.js` le dessine sur un canvas A4 (le navigateur gère l'écriture arabe), `pdf-lite.js` écrit le PDF. Aucune dépendance.
- Types de documents : avis d'échéance, reçu (paiement partiel), quittance, facture, relance (3 niveaux), révision, régularisation.
- **Envoi** : partage natif du PDF (WhatsApp, e-mail…). Sinon : téléchargement, puis WhatsApp ou e-mail avec un message bilingue.
- Les coordonnées et la signature du bailleur se règlent dans Paramètres › Bailleur.

## V2 (prévue)
- E-mail automatique via Brevo, dès que le compte sera créé.
- Stockage de fichiers (bail signé, pièces).
- États des lieux, interventions, agenda.

## Tests
- `tests/immo-rent.test.mjs`, `tests/immo-docs.test.mjs`, ainsi que `db.test.mjs` (« gestion locative »).
- `tests/immo-gestion-ui.mjs`.
- Mis à jour : `editions-ui`, `immo-home-ui`, `immo-part`, `ui-flows`, `facture-ui`.
