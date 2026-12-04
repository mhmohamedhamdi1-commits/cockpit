#!/usr/bin/env bash
# Bloque un commit/push qui contient un secret (jeton, clé privée, JWT…). Usage : secret-scan.sh [fichier…] ; sans argument lit un diff sur stdin.
PAT='(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|ghs_[A-Za-z0-9]{20,}|cfut_[A-Za-z0-9]{20,}|cfat_[A-Za-z0-9]{20,}|sbp_[a-f0-9]{30,}|sb_secret_[A-Za-z0-9_-]{10,}|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|AIza[A-Za-z0-9_-]{30,}|gsk_[A-Za-z0-9]{20,}|sk-or-[A-Za-z0-9-]{20,}|BEGIN [A-Z ]*PRIVATE KEY|https://[^/ :@]+:[^/ @]{8,}@)'
if [ "$#" -gt 0 ]; then hits=$(grep -I -n -E "$PAT" "$@" 2>/dev/null); else hits=$(grep -E "^\+" | grep -v "^+++" | grep -E "$PAT"); fi
# les fausses clés des tests portent des chiffres de remplissage (1234567890…) : elles sont tolérées
hits=$(printf '%s\n' "$hits" | grep -v -E "1234567890123456789012345|fake|FAKE|exemple|example" | sed '/^$/d')
if [ -n "$hits" ]; then
  echo "❌ Secret détecté — commit refusé. Lignes (valeurs masquées) :" >&2
  printf '%s\n' "$hits" | sed -E "s#${PAT}[A-Za-z0-9_.@-]*#[SECRET masqué]#g" | cut -c1-140 >&2
  echo "Retire la valeur (utilise .env, jamais versionné) puis recommence." >&2
  exit 1
fi
