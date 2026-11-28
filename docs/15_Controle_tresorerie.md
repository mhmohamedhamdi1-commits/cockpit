# Contrôle de trésorerie (tableau de bord)

Formule reprise **telle quelle** du classeur `01. [PERSO] Suivi PnL (EUR)`, feuille *Reporting*, ligne 67 « CashFlow » :

`CashFlow(mois) = Résultat − Projets & Investissement + CashFlow(mois précédent) − Impôts`

- Résultat = Revenus − Dépense Totale (dépenses courantes + exceptionnelles) ;
- Projets & Investissement = types « Immobilier », « La bourse », « Entreprise », « eCommerce » ;
- Impôts = type « Impôts » (déduits à partir de janvier 2023, comme dans le classeur) ;
- cumul depuis le premier mois saisi ; seules les opérations **Perso** comptent (l'entreprise n'est jamais additionnée).

Comparaison : cashflow théorique du mois courant ↔ **Disponible** du dernier relevé (comptes « disponibles » existants, hors compte portant le nom d'un projet ; les relevés anciens ne servent plus). C'est le « Calcul Reporting / Montant dispo / Gap » de la feuille *Patrimoine*. Écart > max(20 €, 0,5 % du disponible) : bandeau d'alerte, alerte « À surveiller » et notification hebdomadaire.

Vérification : `node tools/pnl-check.mjs "<classeur>.xlsx"` rejoue la formule sur les feuilles Revenues/Expenses et la compare à la ligne 67 de l'Excel, mois par mois (71 mois, 0 écart au 28/11/2026).
