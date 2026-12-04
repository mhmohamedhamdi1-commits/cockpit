# Reporting façon Excel et application Finance Immo (29 novembre 2026)

## 1. Le Reporting (Finance, Finance Immo, Cockpit)

C'est un nouvel écran **Reporting**, reproduit d'après la capture de ta feuille « Reporting » (01. [PERSO] Suivi PnL) :

- **Colonnes** : l'année précédente (total), les 12 mois de l'année, le total de l'année, l'année suivante. Le **mois en cours est en jaune**. Les flèches ‹ › changent d'année.
- **Couleurs de la feuille** : en-têtes et colonnes d'année bleu marine, Revenu sur bandeau bleu, dépenses sur fond jaune pâle et bandeaux saumon, Résultat en vert, Projets & Investissement en lavande, Impôts IR en bleu clair, CashFlow et % Épargne en cyan, Patrimoine en vert clair. Les montants sont entiers, « - » pour zéro, les négatifs en rouge.
- **Lignes (Finance)** :
  - Revenu entreprise, Revenu immobilier, Revenu boursier, Revenu Football, e-commerce, Autres → **Revenu**
  - Logement, Mobilité, Alimentation & Restauration, Santé & Bien-être, Shopping & Loisirs, Télécoms & abonnements, Cadeaux, Impôts & frais administratifs, Autres → **Dépense courante**
  - Voyages, Événements exceptionnels → **Dépense exceptionnelle** → **Dépense totale**
  - **Résultat** = Revenu − Dépense totale
  - Immobilier, La bourse, Entreprise, eCommerce → **Projets & Investissement**
  - **Impôts IR**
  - **CashFlow** : la formule de ta feuille (cumul de Revenu − Dépenses − Projets & Investissement − Impôts), ajustement de rapprochement inclus à partir de son mois. Elle est identique au contrôle de l'accueil.
  - **Patrimoine** en fin de mois (comptes + bourse + ta part immobilière)
  - **% Épargne** = Résultat / Revenu
- **Détail** : une ligne marquée ▸ se déplie pour montrer ses catégories. Le bouton « Tout déplier / replier » agit sur tout le tableau.
- **Correspondance avec tes catégories** :
  - Salaire & primes → Revenu entreprise
  - Distribution <projet> → Revenu immobilier (rôle rev_immo)
  - Dividendes → Revenu boursier
  - Groupe Alimentation → Alimentation & Restauration
  - Groupes Exceptionnel + Équipement → Événements exceptionnels
  - Une catégorie non prévue va dans « Autres ».
- **Sur iPhone** : le tableau défile horizontalement, la colonne des libellés reste fixe et le mois en cours s'affiche au centre.

### Reporting immobilier (Finance Immo, et Cockpit → Reporting → Immobilier)

Même présentation, en dirhams, **ma part ou 100 %**, par projet ou tous projets :

- Loyer, Charges refacturées → **Revenu locatif**
- Charges d'exploitation par catégorie → **Dépense d'exploitation** → **Résultat d'exploitation**
- **Investissement** net (travaux, acquisition, moins les remboursements)
- **Financement net** (apports, prêts, remboursements, distributions aux associés, cautions)
- **Trésorerie du projet** et **taux d'occupation** en fin de mois
- **% Marge**

## 2. Quatre applications, un seul compte

| Application | Contenu | Adresse |
|---|---|---|
| **Finance** | Accueil perso, **Reporting**, Opérations, Patrimoine, Automatismes, Paramètres | https://finance-mh.pages.dev |
| **Finance Immo** (nouvelle) | Accueil = projets, loyers, locataires, associés ; **Reporting immobilier** ; opérations et récurrents immobiliers ; notifications loyers et électricité | https://finance-immo-mh.pages.dev |
| **Finance Pro** | Entreprise, Bourse, Conseils ; Opérations (entreprise), Impôt, Objectifs, Actualités, Patrimoine (lecture) ; tuile vers Finance Immo | https://finance-pro-mh.pages.dev |
| **Cockpit** | Tout, avec les deux reportings | https://cockpit-finances.pages.dev |

Les adresses de développement sont les mêmes avec « -dev » (finance-immo-mh-dev, etc.).

## 3. Recette

- `tests/report.test.mjs` : 4/4. Couvre les colonnes, chaque ligne de la feuille, un CashFlow identique à la formule du contrôle de trésorerie, l'ajustement, le patrimoine, et l'immobilier (signes, part, trésorerie, occupation).
- `tests/editions-ui.mjs` : 79/79 sur les 4 applications, ordinateur et iPhone. Couvre les menus, le reporting (colonnes, lignes, couleurs, détail, années), ma part / 100 %, les activités, les récurrents et les notifications.
- Suites existantes : 178 tests unitaires, interface 61 + 90 + 67 + 36 + 29 + 22 + 15, entreprise : tout est vert.
