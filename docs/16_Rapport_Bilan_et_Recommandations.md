# Cockpit — Bilan de l’application, comparaison et plan pour ton argent

*Rapport du 28 novembre 2026. Chiffres tirés de tes données dans l’application, en lecture seule, ce jour-là. Pour la bourse : consensus publié des analystes (Yahoo Finance). Pour l’immobilier : sources publiques 2025-2026, listées dans l’application.*

## 1. En bref

- **Livré aujourd’hui :** le relevé de soldes et « Mes comptes » sont refaits. Les noms des comptes sont lisibles et « Disponible » est un simple choix Oui / Non. Le logo est noir partout. Une nouvelle brique **Recommandations** arrive avec cinq onglets : *Mon plan*, *Bourse*, *Immobilier*, *Startups* et *Assistant IA*.
- **Points forts de l’application :** elle réunit perso, entreprise, immobilier au Maroc et bourse dans un seul outil, avec un contrôle de trésorerie au centime. C’est plus complet que la plupart des applications du marché sur ton profil (France + Maroc, salarié + entrepreneur + bailleur).
- **Principal manque :** il n’y a pas de connexion bancaire automatique. Les soldes et les opérations arrivent par saisie ou par import. C’est le chantier n°1 si tu veux zéro effort.
- **Ton argent ne dort pas. C’est l’inverse :** tu n’as presque pas de coussin de sécurité (2 059 € disponibles pour 3 995 € de dépenses typiques par mois). Ta bourse est concentrée à 56 % sur Intel (−54 %) et 96 % dans la technologie. 76 % de ton patrimoine est dans un seul immeuble au Maroc.
- **Priorités, dans l’ordre :**
  1. Constituer environ 24 000 € de réserve, en 9 mois ou plus vite en allégeant Intel.
  2. Ramener chaque action sous 15 % du portefeuille.
  3. Bâtir un socle d’ETF monde dans le PEA.
  4. Lancer un programme mensuel automatique.
  5. Seulement ensuite : PER, nouvel investissement immobilier, startups.

## 2. Ce qui a été corrigé et ajouté aujourd’hui

| Demande | Ce qui a été fait |
|---|---|
| Relevé : titres des lignes invisibles, colonne « bloqué » trop large | Le relevé passe en liste : nom du compte en gras, statut (point vert « Disponible » / gris « Bloqué »), dernier solde, montant avec la devise dans le champ. « Mes comptes » : nom sur toute la largeur, devise compacte, Disponible = **Oui / Non**. Testé sur iPhone et ordinateur. |
| Logo toujours noir | Le logo est noir dans tous les thèmes, y compris en mode sombre (fin liseré pour le distinguer du fond). Les icônes de l’application ont été renommées pour forcer leur mise à jour. **Sur iPhone : supprime l’icône Cockpit de l’écran d’accueil puis réinstalle-la** (Safari → Partager → « Sur l’écran d’accueil »), car iOS garde l’ancienne icône en mémoire. |
| Brique Recommandations | Nouvel écran (menu « Recommandations » et carte « Que faire de ton argent ? » sur l’accueil). Détail en section 5. |

## 3. Bilan de l’application

### Points forts

1. **Tout ton patrimoine au même endroit :** perso, entreprise, immobilier au Maroc (lots, locataires, loyers, associés, ta part de 67 %), bourse, impôt. Peu d’applications savent gérer un salarié français qui est aussi entrepreneur et bailleur au Maroc.
2. **Des chiffres justes et vérifiables :** cashflow calculé avec la formule de ton Excel et comparé au disponible du dernier relevé, alerte en cas d’écart. Patrimoine sans double comptage. Taux MAD/EUR réel au jour de chaque opération.
3. **Sécurité de niveau bancaire :** code à 6 chiffres (MFA) côté serveur, verrouillage Face ID sur l’appareil, données isolées par compte, sauvegardes externes chiffrées, points de restauration, historique des suppressions.
4. **Marche partout, même hors ligne :** iPhone, PC et web avec la même base, synchronisation en temps réel, saisie hors connexion envoyée au retour du réseau.
5. **Gestion locative complète :** quittances et retards de loyers, relances SMS/WhatsApp en arabe, rappels (électricité, URSSAF, déclarations), lien d’invitation en lecture seule pour un associé.
6. **Pilotage :** santé financière notée, comparaisons France / Maroc / monde, objectifs, simulateur d’impôt, briefing d’actualités du matin, mode présentation (montants masqués), FR / EN / AR.
7. **Coût : 0 € par mois** (Supabase gratuit, Cloudflare Pages). Plus de 450 contrôles automatiques à chaque version.
8. **Nouveau aujourd’hui :** des recommandations personnalisées et expliquées, avec un assistant IA gratuit.

### Points faibles (honnêtement)

1. **Pas de synchronisation bancaire automatique :** il faut saisir ou importer (CSV / PDF Revolut). Finary ou Bankin’ se connectent directement aux banques.
2. **Relevés de soldes manuels :** le patrimoine n’est à jour qu’après un relevé.
3. **Contrats non valorisés automatiquement :** assurance-vie, PER, livrets avec intérêts, prêts (capital restant dû).
4. **Bourse de Casablanca non couverte** (pas de source de cours gratuite et fiable). La source des cours (Yahoo Finance) est non officielle : elle peut changer sans prévenir.
5. **Application web installée (PWA), pas une application native :** pas de widgets iPhone, notifications iOS plus limitées, Face ID local seulement (Supabase gratuit refuse les clés d’accès côté serveur).
6. **Budget prévisionnel :** il n’y a pas de budget par catégorie avec alerte de dépassement en cours de mois.
7. **Données immobilières de marché :** références annuelles à revalider. Il n’y a pas de flux d’annonces en temps réel (les sites d’annonces n’ont pas d’API publique gratuite).
8. **Hébergement gratuit :** une seule région, quotas du plan gratuit (largement suffisants aujourd’hui).

## 4. Comparaison avec les autres applications

| Catégorie | Exemples | Ce qu’elles font mieux | Ce que Cockpit fait mieux | À reprendre dans Cockpit |
|---|---|---|---|---|
| Banques en ligne | Revolut, Boursorama, LCL | Données bancaires en direct, paiements, cartes, catégorisation automatique | Vue multi-banques et multi-pays, immobilier au Maroc, impôt, entreprise | Catégorisation automatique par IA, résumé mensuel |
| Agrégateurs de patrimoine | Finary | Connexion automatique banques / courtiers / crypto, valorisation de l’assurance-vie, frais cachés | Locatif au Maroc détaillé (lots, loyers, associés), contrôle de trésorerie, entreprise, gratuit | Connexion bancaire, analyse des frais, dividendes à venir |
| Budget | Bankin’, Linxo | Budgets par catégorie, alertes de dépassement, abonnements détectés | Patrimoine, immobilier, fiscalité | Budgets mensuels + alertes, détection des abonnements |
| Bourse | Trade Republic, Zonebourse, Yahoo Finance | Ordres de bourse, analyses détaillées, alertes de cours | Consensus appliqué à TON portefeuille (poids, concentration, PEA) | Alertes de cours (objectif / stop), calendrier des dividendes |
| Gestion locative | Rentila, BailFacile | Baux, états des lieux, régularisation des charges | Maroc, MAD, associés, relances en arabe | Modèles de bail et de quittance, indexation des loyers |
| Robo-advisors | Yomoni, Nalo | Gestion pilotée, rééquilibrage automatique | Conseil global (immobilier + bourse + impôt) sans frais | Rééquilibrage suggéré chaque trimestre |
| Actualités | Google Actualités, Les Echos | Couverture large | Tri selon tes projets (luxe, immobilier, Maroc, tes titres) | Alerte « actualité sur une action que je détiens » |

## 5. La brique « Recommandations »

| Onglet | Ce qu’il fait | Sources et règles |
|---|---|---|
| **Mon plan** | Épargne de précaution (cible = mois de dépenses typiques), argent qui dort, actions priorisées, répartition par profil (Prudent / Équilibré / Dynamique), programme mensuel, intérêt du PER selon ta tranche d’impôt, projection sur 10 ans | Tes opérations des 12 derniers mois, tes relevés, ta bourse, ton immobilier, ton écran Impôt, tes objectifs |
| **Bourse** | Avis sur chacune de tes lignes (Renforcer / Conserver / Alléger / Vendre), meilleures idées d’achat parmi 77 grandes valeurs (France, Europe, États-Unis, au plus 3 par secteur), **chutes temporaires** (−20 % ou plus sur un an mais toujours recommandées), **introductions en bourse** récentes et à venir | Consensus publié des analystes (note de 1 à 5, objectif de cours moyen), mis à jour toutes les 12 h. Calendrier des IPO du Nasdaq (Nasdaq + NYSE) |
| **Immobilier** | Ta capacité d’achat (endettement 35 %). 56 marchés classés par rendement net estimé : Casablanca, Marrakech, Rabat, Tanger, Agadir, Fès, Paris par arrondissement, Île-de-France, villes françaises à fort rendement. Liens directs vers les annonces (Mubawab, Avito, Yakeey, Sarouty, SeLoger, Leboncoin, Bien’ici, PAP). **Analyseur d’annonce** : rendement brut/net, mensualité, cash-flow, rendement de l’apport, prix au m² comparé au quartier, verdict ; liste d’annonces suivies | Prix et loyers médians 2025-2026 (43 sources publiques citées dans l’application) |
| **Startups** | Enveloppe maximale selon ton profil, ticket conseillé, règles de prudence, plateformes régulées (WiSEED, Anaxago, Sowefund, Tudigo, LITA.co, Republic Europe, Crowdcube, France Angels), levées de fonds récentes | Flux Maddyness, FrenchWeb, EU-Startups |
| **Assistant IA** | Questions libres ou rapides (« Que faire de mon argent ce mois-ci ? », « Que vendre, que renforcer ? », « Quel investissement immobilier ? »…). L’assistant reçoit un **résumé chiffré** de ta situation : jamais tes noms, e-mails ni libellés | Google Gemini 2.5 Flash (gratuit, conseillé), Groq Llama 3.3 70B ou OpenRouter. Avec **ta** clé gratuite, testée puis stockée sur le serveur, illisible depuis l’application. 60 questions par jour |

**Activer l’assistant IA (2 minutes, une seule fois) :**

1. Va sur aistudio.google.com/app/apikey avec un compte Google, puis clique « Create API key ».
2. Copie la clé (elle commence par « AIza »).
3. Dans Cockpit, ouvre Recommandations → Assistant IA, colle la clé, puis clique « Tester et activer ».

Pourquoi ta propre clé : aucune IA de ce niveau n’est utilisable gratuitement sans compte. Avec ta clé personnelle gratuite, l’application reste à 0 € et tes questions ne passent par aucun tiers en dehors de Google. En offre gratuite, Google peut utiliser les échanges pour améliorer ses modèles, d’où l’envoi d’un résumé chiffré uniquement.

## 6. Ce que tu dois faire avec ton argent

### Ta situation au 28 novembre 2026

| Poste | Montant | Commentaire |
|---|---|---|
| Disponible (comptes courants, cash, épargne LCL) | **2 059 €** | Moins d’un mois de dépenses |
| Caution (bloquée) | 1 200 € | — |
| Bourse | **36 223 €** | Intel 56 % (moins-value latente −54 %), Alphabet 37 %, LVMH 4 %, Anthropic 3 % ; 96 % technologie ; aucun ETF |
| Immobilier (ta part de 67 % d’Amal 1) | **123 171 €** | 76 % de ton patrimoine ; loyers encaissés sur 12 mois : environ 18 000 € (100 %) |
| Revenus moyens | 8 549 € / mois | Salaires ≈ 82 900 € / an ; tranche d’impôt **30 %** |
| Dépenses | 5 006 € / mois en moyenne, **3 995 €** typiques (médiane) | Juin et juillet exceptionnels (≈ 11 000 €) |
| Capacité d’épargne | **≈ 3 540 € / mois** | Sur 12 mois tu as investi ≈ 44 600 € (≈ 3 700 € / mois), donc presque tout ce que tu as gagné en plus |

**Diagnostic :** tu épargnes et tu investis beaucoup, c’est très bien. Mais tu investis sans filet. Une dépense imprévue (travaux à Amal, voiture, santé, période sans revenu) t’obligerait à vendre des actions au mauvais moment. Et ton patrimoine financier repose presque entièrement sur deux actions technologiques américaines.

### Le plan, dans l’ordre

**1. Coussin de sécurité : 24 000 € (6 mois de dépenses typiques). Priorité absolue.**

- Où : Livret A (plafond 22 950 €) puis LDDS (12 000 €). Disponible à tout moment, sans impôt.
- Comment : virement automatique de **2 480 € par mois** le lendemain du salaire. Objectif atteint en **9 mois**, vers fin août 2027.
- Plus vite : utilise une partie de la vente d’Intel (point 2) pour en constituer immédiatement la moitié.

**2. Intel : alléger, sans tout vendre au plus bas.**

- Consensus de 43 analystes : note 2,5/5 (« conserver »), objectif moyen 89,9 $ pour un cours de 57,4 $, soit +57 % de potentiel théorique. L’action est 60 % sous son plus haut de l’année.
- Le problème n’est pas Intel en soi, c’est son poids : 56 % du portefeuille.
- Action : vendre **environ 14 900 €** en 2 ou 3 fois sur les prochaines semaines, pour revenir à 15 %. La moins-value réalisée (ligne en compte-titres) se déduit de tes plus-values des 10 années suivantes : elle a donc une valeur fiscale.
- Répartition de la vente : environ 7 000 € vers le coussin de sécurité, environ 7 900 € vers un **ETF MSCI World dans ton PEA** (via un virement vers le PEA).

**3. Alphabet : conserver, et corriger le compte.**

- Consensus « achat fort » : 1,4/5 par 54 analystes, objectif 395 $ pour un cours de 275 $ (+44 %), −33 % sur un an. À garder.
- Attention : Alphabet est noté dans ton **PEA**, or une action américaine n’y est pas éligible. Vérifie chez ton courtier : c’est probablement un compte-titres, à corriger dans tes ordres pour que le calcul de l’impôt soit juste.

**4. LVMH : conserver, ne pas renforcer.**

- Consensus « achat » : 2,0/5, objectif 487,5 € pour un cours de 401 € (+22 %), −39 % sur un an.
- Tu travailles chez LVMH : ton salaire dépend déjà de l’entreprise. N’augmente pas ce risque en achetant plus d’actions LVMH (en dehors d’un éventuel plan d’épargne groupe avec abondement, qui reste intéressant).

**5. Anthropic : conserver la petite ligne.**

- Introduction le 19 novembre à 83 $, environ +10 % depuis.
- Les premiers mois sont très volatils. 3 % du portefeuille, c’est la bonne taille ; attends la fin de la période de blocage (environ 6 mois) avant de renforcer.

**6. Programme mensuel automatique.**

- Pendant les 9 premiers mois : environ 900 € par mois, en priorité sur l’**ETF MSCI World au PEA**.
- Ensuite, environ 3 000 € par mois en profil équilibré :

| Poche | Par mois | Où |
|---|---|---|
| ETF actions monde | 1 350 € | PEA (ETF éligible MSCI World), achat programmé |
| Apport immobilier | 600 € | Livret / fonds en euros, en attendant le prochain achat |
| PER | 450 € | PER individuel en ligne, ETF ou gestion pilotée |
| Assurance-vie (fonds en euros) | 300 € | Contrat en ligne sans frais d’entrée |
| Actions choisies (idées de l’onglet Bourse) | 150 € | PEA / compte-titres, jamais plus de 5 % du patrimoine par titre |
| Startups / financement participatif | 150 € | 10 projets ou plus, plateformes agréées |

**7. PER : 30 % d’impôt en moins sur chaque euro versé.**

- Avec ta tranche à 30 %, 1 000 € versés coûtent 700 €. Ton plafond estimé est de 8 288 € par an.
- Cette année, ne verse que si ton coussin est entamé ; sinon, commence en 2027 (versement mensuel, puis complément en décembre).

**8. Immobilier : pas de nouvel achat avant le coussin.**

Ensuite, choisis la stabilité plutôt que le rendement affiché :

| Marché | Rendement net estimé | Pourquoi |
|---|---|---|
| Rabat – Agdal | ≈ 5,2 % | Demande forte (étudiants, fonctionnaires, cadres), risque faible |
| Casablanca – Sidi Maarouf | ≈ 5,2 % | Pôle de bureaux (offshoring), loyers réguliers |
| Marrakech – Guéliz | ≈ 4,8 % (davantage en courte durée) | Liquide, mixte longue / courte durée |
| Saint-Étienne, Mulhouse (France) | 7 à 8 % | Très rentable sur le papier, mais vacance élevée et revente difficile : seulement avec un bon gestionnaire |
| Paris | ≈ 2,5 % | Valeur refuge, peu rentable en location |

- Comme 76 % de ton patrimoine est déjà immobilier et au Maroc, les prochains euros devraient aller d’abord vers les actifs financiers.
- Un deuxième bien reste pertinent à crédit, dans 12 à 18 mois : un T2 à Rabat Agdal ou Casablanca Sidi Maarouf.
- Teste chaque annonce dans l’analyseur avant de visiter.

**9. Startups : pas maintenant.**

- Enveloppe maximale : 5 % du patrimoine financier, soit environ 2 000 € aujourd’hui.
- Démarre une fois le coussin constitué, en 10 tickets de 150 à 300 €.

**10. Fiscalité franco-marocaine.**

- Tes loyers marocains (ta part) se déclarent en France (déclaration 2047 vers la 2042, crédit d’impôt prévu par la convention franco-marocaine).
- L’écran Impôt les pré-remplit : fais-les valider une fois par un expert-comptable.

### Ce que ça change

Selon les hypothèses de l’application (rendement moyen d’environ 6 % par an pour le profil équilibré, inflation de 1,8 %), suivre le programme représente **≈ 146 700 € dans 10 ans**, contre ≈ 90 800 € en pouvoir d’achat si la même épargne restait sur un compte courant. Le coussin, lui, te protège dès le premier jour.

*Recommandations pédagogiques calculées à partir de tes données et de sources publiques. Elles ne remplacent pas un conseiller en investissement financier agréé, notamment avant un achat immobilier ou une vente importante. Le consensus des analystes n’est pas une garantie.*

## 7. Ce qu’il reste à ajouter pour une application « parfaite »

| Priorité | Évolution | Bénéfice | Effort / coût |
|---|---|---|---|
| 1 | **Connexion bancaire automatique** (agrégateur agréé DSP2 : Powens, Bridge…) | Plus aucune saisie, soldes à jour chaque jour | Moyen. Agrégateur payant (quelques euros à quelques dizaines d’euros par mois), à valider |
| 1 | **Budgets mensuels par catégorie** + alertes de dépassement | Maîtriser les mois à 11 000 € | Faible |
| 1 | **Conseil de la semaine** dans la notification du matin (nouvelle opportunité, coussin, écart de trésorerie) | La recommandation vient à toi | Faible |
| 1 | **Alertes de cours** (objectif, stop) et actualité d’un titre détenu | Réagir aux chutes | Faible |
| 2 | **Catégorisation des imports par IA** + détection des abonnements et frais bancaires | Imports en un clic, économies | Moyen |
| 2 | **Lecture des PDF par IA** (avis d’impôt, relevés de banque, contrats) | Remplissage automatique | Moyen |
| 2 | **Assurance-vie / PER / prêts** valorisés (unités de compte, capital restant dû, tableau d’amortissement) | Patrimoine net exact | Moyen |
| 2 | **Dividendes à venir** et calendrier des résultats de tes titres | Prévoir les revenus | Faible |
| 2 | **Questions en langage naturel sur tes données** (« combien en restaurants cette année ? ») | Analyse instantanée | Moyen (IA déjà branchée) |
| 3 | **Bourse de Casablanca** (cours via une source dédiée) | Titres marocains | À étudier (source fiable) |
| 3 | **Application native** (même code, emballage iOS/Android) | Vrai Face ID côté serveur, widgets, notifications fiables | Moyen + 99 $/an Apple |
| 3 | **Nom de domaine** et **mode foyer** (conjoint, associés) | Image et partage | Faible / moyen |

## 8. Recette réalisée

| Contrôle | Résultat |
|---|---|
| Tests du moteur de recommandations (plan, analystes, IPO, annonces, zones, IA) | 14/14 |
| Base de données : cache des recommandations et clé d’IA illisible, MFA exigée | 2/2 |
| Interface Recommandations + relevé + comptes (ordinateur, iPhone, mode sombre) | 67/67 |
| Tests unitaires de l’application (PGlite, calculs, imports, impôt…) | 174 réussis (4 ignorés volontairement), 0 échec |
| Parcours d’interface existants (opérations, design, glisser pour supprimer, verrouillage, actualités, impôt, entreprise, imports) | Tous verts |
| De bout en bout sur les vraies bases DEV puis PRODUCTION (comptes jetables supprimés à la fin) : avis d’analystes réels, 76 valeurs analysées, 22 IPO, clé d’IA invalide refusée | 18/18 en dev, 18/18 en production |

## 9. À toi de jouer

1. Réinstalle l’icône sur l’iPhone pour voir le logo noir.
2. Ouvre **Recommandations** et choisis ton profil (Équilibré par défaut) et ton nombre de mois de précaution.
3. Active l’assistant IA avec ta clé Gemini gratuite et pose-lui ta première question.
4. Corrige le compte d’Alphabet (PEA ou compte-titres) dans Bourse.
5. Fais un relevé de soldes à chaque fin de mois : le plan se recalcule tout seul.
