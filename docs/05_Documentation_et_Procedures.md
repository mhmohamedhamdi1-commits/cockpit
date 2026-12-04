# Finance et Finance Immo — documentation et procédures

Deux applications installables (PWA) sur la même base Supabase : **Finance** (perso, https://finance-mh.pages.dev) et **Finance Immo**
(https://finance-immo-mh.pages.dev). Même compte, même MFA, mêmes données. Voir `18_Deux_applications.md`.

## 1. Utilisation
- **Installer** : ouvrir l'adresse dans Safari (iPhone) ou Edge/Chrome → « Ajouter à l'écran d'accueil » / « Installer ».
- **Une fois** : activer les notifications (Paramètres › Notifications), ajouter un 2ᵉ facteur MFA de secours, activer le verrouillage Face ID si souhaité, saisir la cible de cashflow.
- **Au quotidien** : bouton **+** pour saisir ; « Importer un relevé » pour charger le CSV/PDF de la banque ; l'accueil dit où en est le cashflow (réel et estimé).
- **Notifications** (réglables une par une dans Paramètres) : budget du mois, cashflow estimé sous la cible, rappel de saisie, relevé de fin de mois, opérations à valider, récurrents à générer, échéances, loyers en retard / à encaisser, facture d'électricité.

## 2. Architecture
- **Front** : `app/` (JavaScript sans framework), publié par Cloudflare Pages à chaque `git push` (`tools/cloud/pages-build.mjs`, variable `EDITION`).
- **Base** : Supabase Postgres (`supabase/migrations`), RLS partout ; le client ne fait que lire, toute écriture passe par des fonctions SQL qui revérifient compte + MFA.
- **Fonctions Edge** : `rappels` (notifications Web Push, taux de change), `bourse` (cours). Calculs partagés avec l'app : `app/js/core.js`, `util.js`, `schema.js` (copiés dans `supabase/functions/_shared` au déploiement).
- **Sauvegarde externe** : Cloudflare Worker + KV, chiffrée AES-256-GCM (`BACKUP_KEY`).

## 3. Sécurité
| Mesure | Détail |
|---|---|
| Authentification | Mot de passe ≥ 12 caractères + TOTP obligatoire ; **inscriptions fermées** |
| Autorisations | RLS : `user_id = auth.uid()` **et** `aal2` ; écritures par fonctions SQL contrôlées ; rien en anonyme |
| Clés | Seule la clé « publishable » est dans l'app. Les secrets vivent dans `.env` (non versionné) ou dans les secrets Supabase / Cloudflare |
| Transport | HTTPS, HSTS, CSP stricte, X-Frame-Options DENY, no-referrer |
| Dépôt Git | Aucun secret ni donnée réelle ; hooks anti-secrets (`tools/hooks`), gitleaks en CI, clé SSH de déploiement (voir `SECURITY.md`) |

## 4. Sauvegarde
| Niveau | Quoi | Où |
|---|---|---|
| 1 | Chaque modification (avant/après) | Base, `change_log` |
| 2 | Instantanés complets (quotidiens, manuels, avant restauration) | Base, `restore_points` |
| 3 | Sauvegarde chiffrée hors Supabase | Cloudflare KV (90 jours + 1 par mois) |
| 4 | Export Excel manuel (Paramètres › Données) | où tu veux |
| 5 | Export complet en ligne de commande avant une migration lourde | `node tools/cloud/backup-all.mjs` → `backups/` (ignoré par Git) |

Vérifier la sauvegarde externe : `node tools/cloud/verify-backup.mjs`.

## 5. Restauration
- **Erreur ponctuelle** : Paramètres › Données › Historique des modifications › « Annuler » / « Récupérer ».
- **État antérieur complet** : Points de restauration › « Revenir ici » (l'état actuel est sauvegardé d'abord).
- **Depuis un fichier** : Excel exporté par l'app, ou sauvegarde externe. Les lignes d'anciennes activités supprimées (Entreprise) sont écartées.
- **Mot de passe oublié** : « Mot de passe oublié » à la connexion. **Téléphone perdu** : 2ᵉ facteur de secours, sinon supprimer le facteur MFA dans Supabase › Authentication › Users.
- **Projet Supabase perdu** : nouveau projet → `deploy.mjs supabase` → restaurer la dernière sauvegarde externe ou un export Excel.

## 6. Déploiement
Prérequis : `.env` (jamais commité) avec `SUPABASE_ACCESS_TOKEN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
`export PATH=~/.local/node/bin:$PATH` (derrière un proxy d'entreprise : `NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt`).

| Commande | Effet |
|---|---|
| `node --test tests/` | Tests unitaires (calculs, base PGlite, Excel…) |
| `git push origin main` / `release` | Publie les sites dev / prod (build Cloudflare Pages) |
| `[COCKPIT_ENV=dev] node tools/cloud/deploy.mjs supabase` | Schéma, règles, cron, fonctions, authentification (idempotent ; prod depuis `release` seulement) |
| `node tools/cloud/deploy.mjs worker` | Sauvegarde externe |
| `[COCKPIT_ENV=dev] COCKPIT_XLSX=… node tests/e2e-editions.mjs` | Tests de bout en bout avec comptes jetables (supprimés à la fin) |
