# Design « Revolut », thèmes et mode présentation (v4)

- **Habillage** : `app/css/revolut.css` (chargé en dernier, il l'emporte sur `style.css` et les CSS d'écrans). Fond #f7f7f7 / noir, cartes à 24 px sans bordure,
  boutons en pilule (primaire noir, blanc en sombre), contrôles segmentés arrondis, gros chiffres, police **Inter** embarquée (`vendor/fonts`, licence OFL),
  barre latérale épurée (élément actif en pilule grise), barre d'onglets mobile avec bouton « + » central, héros d'accueil (patrimoine, variation, 4 actions rondes),
  pastilles rondes d'icône dans les listes d'opérations. Les dépenses restent en noir, les entrées en vert.
- **Thèmes** (Paramètres › Apparence) : mode Automatique / Clair / Sombre + thèmes de couleur Classique, Minuit, Océan, Forêt, Violet, Corail, Graphite
  (accent, bouton primaire, dégradé du héros). Variables dans `revolut.css` (`:root[data-tc="…"]`), aperçus dans `js/theme.js` (cohérence vérifiée par
  `tests/ui-design.mjs`). Mémorisé par appareil (`themeColor`, `theme`), posé avant le premier affichage par `js/boot.js` (pas de flash), met à jour `<meta name="theme-color">`.
- **Masquer les chiffres** : œil dans la barre du haut de chaque écran, action « Masquer » du héros, touche **P**. `js/privacy.js` remplace tout montant
  (nombre + €, MAD, $, £, CHF), les nombres des cellules numériques et les axes des graphiques par « •••• » dans tout le DOM (écrans, fenêtres, infobulles,
  notifications, contenus ajoutés plus tard) et restitue le texte à l'identique ; pourcentages et dates restent lisibles ; champs de saisie de montants masqués.
