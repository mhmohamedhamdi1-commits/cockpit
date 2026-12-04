# Sécurité

- **Aucun secret dans le dépôt** : les clés vivent dans `.env` (ignoré, mode 600) ou dans les secrets Supabase / Cloudflare. Un hook `pre-commit` / `pre-push` (`tools/hooks`, activé par `git config core.hooksPath tools/hooks`) et un workflow gitleaks bloquent les jetons, JWT et clés privées.
- **Authentification Git** : clé SSH de déploiement limitée à ce dépôt ; aucun jeton dans l'URL du remote (`transfer.credentialsInUrl=die`).
- **Données personnelles** : aucune donnée réelle dans `tests/` ni `docs/` ; les rapports de migration et sauvegardes sont écrits hors du dépôt ou dans des dossiers ignorés.
- **Signalement** : vulnérabilité → message privé au propriétaire du dépôt (pas d'issue publique).
