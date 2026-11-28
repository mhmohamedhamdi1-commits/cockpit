# Briefing d'actualités du matin

Notification quotidienne (marchés + politique + sport + finance/immobilier/fiscalité/Maroc/tech) choisie **d'après tes données**, et écran « Actualités ».

## Fonctionnement
1. **Collecte** (Edge Function `rappels`, toutes les heures) : à `notif_heure − 1` de chaque compte (7 h par défaut) si les actualités ont plus de 3 h (rattrapage si plus de 24 h), 45 flux RSS/Atom publics en parallèle (8 s maximum par flux ; un flux en panne n'empêche rien), puis cours des indices et devises (API Yahoo). Résultat dans les tables communes `actus` et `marches` (migration `0008_actus.sql`, lecture seule avec MFA, purge au-delà de 10 jours). Bouton « Actualiser » : collecte immédiate (au plus toutes les 10 minutes).
2. **Personnalisation** (`app/js/actus.js`) : mots-clés tirés de tes **titres de bourse** (et alias : Alphabet → Google, YouTube, Gemini…), de tes **clients et entreprises**, de ton **immeuble** (Maroc → dirham, immobilier marocain) et de tes **centres d'intérêt** (Paramètres › Briefing du matin ; défaut : LVMH, luxe, Maroc, immobilier, micro-entreprise, URSSAF, impôt sur le revenu, loi de finances, CAC 40, intelligence artificielle, football). Score = (poids de la catégorie + bonus des mots-clés) × fraîcheur (demi-vie 20 h) ; doublons fusionnés ; la politique ne noie pas le reste. Chaque article « Pour toi » indique **pourquoi** il est là.
3. **Notification** (`briefing:AAAA-MM-JJ`, à l'heure du point du matin, ≤ 240 caractères) : ligne marchés (CAC 40, S&P 500, EUR/MAD, variation de ton portefeuille), 1 titre politique, 1 sport, 1 à 2 titres finance/immobilier/fiscalité/Maroc/tech, en priorité les articles liés à tes données. Un appui ouvre `#/news`.

## Sources (vérifiées le 28/11/2026 : 45 flux sur 45 répondent, 5 marchés sur 5)
Politique : Le Monde (politique, Europe), franceinfo (politique, monde), Le Figaro (politique, international), BFM. Sport : RMC Sport (football, F1, tennis), Le Monde, Le Figaro, franceinfo. Finance : Le Monde, Le Figaro (économie, flash éco, sociétés), franceinfo, BFM Business, ABC Bourse, La Tribune. Immobilier : Le Figaro, Le Monde, franceinfo. Fiscalité & entreprise : Le Figaro (impôts), franceinfo, Le Revenu, Le Monde (argent). Maroc : Hespress FR, LesEco.ma, TelQuel, Challenge.ma, Yabiladi, La Vie éco, Le Monde (Maroc). Tech & IA : Numerama, Le Monde (Pixels), franceinfo, BFM Tech, Siècle Digital.
**Refusés ou introuvables le 28/11/2026** (HTTP 403/404) : Les Echos, L'Équipe, Médias24, Le360, Capital, Boursorama, LCI, BFM Sport/Bourse/Immo, economie.gouv.fr (flux sans article), URSSAF/Service-Public (404).
Contrôle à tout moment : `export NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt; node tools/cloud/actus-probe.mjs` (liste les flux qui marchent, un exemple de notification et le « Pour toi » du moment).

## Limites
- **Titres et liens seulement** (plus un extrait de 200 caractères au maximum) : jamais le texte des articles. Les flux du Monde sont réservés « à un usage strictement personnel, non professionnel et non collectif » : l'usage ici est celui d'une application personnelle ; ne pas ouvrir le briefing à d'autres utilisateurs sans accord des éditeurs.
- Les flux peuvent changer d'adresse : le sondage ci-dessus le dit ; un flux en échec est simplement ignoré.
- Les indices Yahoo sont parfois différés ; EUR/MAD est un taux de marché, pas celui de ta banque.
- Les marqueurs de catégorie de la notification sont des emojis (affichage selon le téléphone).

## Réglages
Paramètres › **Briefing du matin** : activer, catégories, centres d'intérêt, « Voir un exemple ». L'heure se règle dans Notifications (« Heure du point du matin »). Paramètres stockés : `notif_actus`, `actus_categories`, `actus_interets`.

## Ajouter un flux
Dans `app/js/actus.js`, tableau `FEEDS` : `F('identifiant', 'Média', 'categorie', 'https://…/rss.xml')` (catégories : politique, sport, finance, immobilier, fiscalite, maroc, tech). Vérifier avec le sondage, puis déployer (`deploy.mjs supabase` copie le module dans la fonction).

## Déploiement
Migration `0008_actus.sql` (rejouable) + fonction `rappels` (qui importe `_shared/actus.js`, copié par `deploy.mjs`). Aucune clé payante.
