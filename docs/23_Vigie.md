# 23 — Brique « Vigie » dans Finance : opportunités de marché en direct

**Principe.** Vigie balaie automatiquement tout le marché liquide, aux États-Unis et sur les grandes places européennes. Elle analyse les meilleurs candidats avec des méthodes documentées et propose des opportunités argumentées :
- d'**achat** ;
- de **vente** ou d'**allègement** sur les positions détenues.

Pour chaque opportunité, l'utilisateur fait l'une de deux choses :
- **valider** en indiquant la quantité réellement achetée ou vendue (et le prix) ;
- **rejeter**.

Il n'y a ni liste de suivi à constituer, ni bouton à actionner, ni courtier, ni quota de requêtes.

**Indépendance.** Tables `vigie_*` séparées. Aucune lecture ni écriture des données de Finance. Seule l'Edge Function `vigie` écrit en base (le client ne fait que lire, en aal2).

## Quotas, confiance, lisibilité (05/12/2026, à la demande de l'utilisateur)
- **Au moins 20 propositions d'achat** maintenues ouvertes : 15 actions américaines et 5 du reste du monde. Ces quotas sont réglables. À chaque balayage, Vigie complète avec les meilleures opportunités, classées par confiance, sans seuil imposé.
- **Reste du monde** : Europe (FR, DE, NL, GB, CH, IT, ES), Canada, Japon, Australie, Hong Kong. Pour chaque place, on retient les 250 plus grandes capitalisations, avec des seuils convertis en devise locale (les capitalisations londoniennes sont en pence). La région d'un titre se déduit du suffixe de son symbole.
- **Indice de confiance /100** sur chaque proposition (Élevée ≥ 75, Bonne ≥ 60, Moyenne ≥ 45, Faible), avec ses facteurs : nombre de signaux concordants, réussite passée du signal sur le titre, contexte de marché, résultats imminents, entrée tardive, avis des analystes. Ce n'est pas une probabilité de gain.
- **Cartes courtes** : une phrase de résumé (au plus 3 signaux), le plan sur une ligne, le risque principal, puis Valider (quantité et prix) ou Rejeter. Les méthodes, statistiques, avis pour et contre, actualités et le graphique sont repliés dans « Détails ».
- Analyse en deux passes, pour tenir dans la limite de calcul des fonctions (2 s de CPU) : score rapide sur environ 80 candidats, puis statistique historique pour les meilleurs (quotas + marge).

## Données (sans clé ni compte)
- Source : Yahoo Finance, API publique non officielle, vérifiée le 05/12/2026 depuis le serveur.
- **Screener** : univers filtré (capitalisation > 2 Md, volume moyen > 300 000, cours > 5). Environ 1 700 actions US et 1 000 européennes ; 89 champs par titre : moyennes 50 et 200 jours, plus haut 52 semaines, résultats, consensus des analystes, PER…
- **Cotations groupées (v7)** : actions US en « Nasdaq Real Time Price » ; autres places souvent différées de 15 minutes. Chaque cours affiche son statut.
- **Historiques 2 ans (v8)** : mis en cache (`vigie_series`), une fois par jour au plus par titre.
- **Actualités (recherche)** : titres et sources, affichés comme faits rapportés.
- Limites : API non officielle, elle peut changer ou ralentir ; les incidents sont journalisés dans `vigie_scans.errors`.

## Pipeline (`supabase/functions/vigie/index.ts`, tâche `vigie-live` : toutes les 5 min, lun-ven, 07:00-21:55 UTC)
1. **Contexte de marché** : S&P 500 et Euro Stoxx 50 par rapport à leurs moyennes 50 et 200 jours, plus le VIX. Résultat : favorable, neutre ou défavorable, avec une exposition conseillée (Faber 2007).
2. **Univers** : screener des marchés ouverts, puis présélection sur la photographie (`snapshotScore`). Environ 45 candidats, plus les positions détenues.
3. **Analyse approfondie** (`app/js/vigie/skills/opportunities.js`) sur 2 ans de données, cours du moment compris. Signaux :
   - tendance : momentum temporel (Moskowitz, Ooi & Pedersen 2012) ;
   - cassure du plus haut 52 semaines avec volume (George & Hwang 2004) ;
   - momentum 12-1 mois relatif à l'indice (Jegadeesh & Titman 1993 ; Asness et al. 2013) ;
   - volume anormal (Gervais, Kaniel & Mingelgrin 2001) ;
   - repli RSI(2) dans une tendance (Connors & Alvarez 2009) ;
   - compression de volatilité (Bollinger) ;
   - dérive post-résultats (Bernard & Thomas 1989).
   
   Chaque signal est ensuite mesuré sur le titre lui-même, sur 2 ans, avec bonus ou malus selon le résultat. D'autres malus s'appliquent : entrée tardive, résultats imminents, consensus négatif, marché défavorable. Le score va de 0 à 100.
4. **Plan** : stop à 2-2,5 ATR, objectifs à 2R et 3R, horizon. Taille = 1 % du capital risqué jusqu'au stop, ajustée au contexte de marché et plafonnée par les limites, en euros (taux de change du jour).
5. **Ventes** : chaque position est réévaluée à chaque balayage. Déclencheurs :
   - stop « chandelier » (plus haut des 22 séances − 3 ATR) ou stop initial touché ;
   - tendance cassée ;
   - prise de bénéfices partielle (2R et RSI > 75) ;
   - allègement avant des résultats ;
   - dépassement de la limite par ligne ;
   - marché défavorable sur une ligne perdante.
6. **Propositions par utilisateur** :
   - réglages : score minimum, nombre maximal d'achats ouverts, régions ;
   - pas de nouvelle proposition sur une valeur rejetée depuis moins de 3 jours ;
   - expiration automatique quand l'opportunité disparaît.

## Interface (`app/js/views/vigie.js`)
Onglets : Opportunités (validation avec quantité ou rejet), Positions (multi-devises, saisie des titres déjà détenus par symbole), Synthèse, Historique, Marché et méthodes, Réglages. Les cours sont rafraîchis toutes les 30 s quand l'écran est ouvert (mise à jour en place, sans redessiner la page).

## Tests
- `node --test tests/` : `vigie-core` (modules purs, moteur, devises) et `vigie-db` (droits).
- `node tests/vigie-ui.mjs` : fausse API.
- `COCKPIT_ENV=dev node tests/e2e-vigie.mjs` : vraie base dev, vrai balayage depuis le serveur, compte jetable.
- `node tests/e2e-vigie.mjs --prod-readonly` : prod, sans aucune écriture.

## Limites
- Ce n'est pas un flux de marché professionnel : temps réel « Nasdaq Last Sale » pour les États-Unis, différé ailleurs. Analyse toutes les 5 minutes.
- Courbe de valeur convertie au taux de change du jour (approximation).
- Pas de dividendes ; actions uniquement (pas d'ETF dans le balayage).
- Aucune méthode ne garantit un gain : ce sont des tendances statistiques passées.
