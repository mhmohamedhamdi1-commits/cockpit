# Verrouillage biométrique et session (v4)

**Besoin** : se connecter avec Face ID (ou le code du téléphone), sans redemander le code MFA à chaque fois.

**Ce qui est en place**
- **Session conservée par appareil** : après la connexion (mot de passe + code à 6 chiffres), l'appareil garde la session (niveau aal2). Le code n'est redemandé que sur un nouvel appareil ou après une déconnexion. `navigator.storage.persist()` est demandé pour éviter que le navigateur n'efface la session.
- **Verrouillage biométrique** (`app/js/lock.js`, Paramètres › Verrouillage et session) : à l'ouverture, l'écran reste masqué (`#app` inerte) tant que Face ID / Touch ID / Windows Hello / le code de l'appareil n'a pas été vérifié (WebAuthn, authentificateur de plateforme, vérification de l'utilisateur obligatoire). Délai réglable (à chaque ouverture, 1, 5, 15 min, 1 h), « Verrouiller maintenant », « Utiliser mon mot de passe » en secours.
- Après une connexion par code, une proposition unique : « Ouvrir Cockpit avec Face ID ? ».
- Test : `node tests/lock-ui.mjs` (authentificateur WebAuthn virtuel : activation, verrou à l'ouverture, échec puis réessai, délai, verrouillage manuel, désactivation).

**Ce qui n'est pas possible (et pourquoi)** : remplacer le code MFA par Face ID *côté serveur* (facteur WebAuthn ou passkeys Supabase). Testé le 28/11/2026 : l'API de gestion refuse « MFA with WebAuthn not currently supported » et les passkeys répondent « Passkeys are disabled » même activés dans la configuration (fonction non disponible sur l'offre gratuite). Le code TOTP reste donc le 2ᵉ facteur serveur ; à réévaluer si Supabase ouvre la fonction.

**Limite assumée** : le verrouillage est une barrière locale (comme celui d'une application bancaire) : il protège l'appareil, pas le compte. Il est propre à chaque appareil.
