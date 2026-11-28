// Assistant IA (pur : construit les requêtes et lit les réponses ; aucun appel réseau ici).
// Utilisé par la fonction serveur « conseil » (copié dans supabase/functions/_shared) et testé dans tests/reco.test.mjs.
// Fournisseurs gratuits pris en charge, avec la clé personnelle de l'utilisateur :
//   • Google Gemini (AI Studio, offre gratuite) — modèle par défaut gemini-2.5-flash
//   • Groq (offre gratuite) — llama-3.3-70b-versatile
//   • OpenRouter (modèles « :free »)
export const FOURNISSEURS = {
  gemini: { label: 'Google Gemini (gratuit)', modele: 'gemini-2.5-flash', cleUrl: 'https://aistudio.google.com/app/apikey', aide: 'Connecte-toi avec un compte Google sur AI Studio, clique « Create API key », copie la clé (commence par « AIza »).' },
  groq: { label: 'Groq — Llama 3.3 70B (gratuit)', modele: 'llama-3.3-70b-versatile', cleUrl: 'https://console.groq.com/keys', aide: 'Crée un compte Groq, puis « Create API Key » (commence par « gsk_ »).' },
  openrouter: { label: 'OpenRouter (modèles gratuits)', modele: 'meta-llama/llama-3.3-70b-instruct:free', cleUrl: 'https://openrouter.ai/keys', aide: 'Crée un compte OpenRouter, puis une clé (commence par « sk-or- »).' },
};

export const SYSTEME = `Tu es le conseiller patrimonial personnel intégré à l'application « Cockpit » d'un cadre (France, avec un investissement immobilier au Maroc).
Règles :
- Réponds en français, tutoie l'utilisateur, phrases courtes et concrètes, chiffres en euros arrondis.
- Appuie-toi UNIQUEMENT sur les données fournies (JSON « contexte ») et sur des principes reconnus (épargne de précaution, diversification, horizon, coût, fiscalité française : PEA, assurance-vie, PER, IR-PME ; fiscalité marocaine si l'immobilier au Maroc est concerné).
- Donne un plan d'action priorisé et chiffré (quoi, combien, où, quand), puis les risques. Pas de promesse de rendement.
- Si une donnée manque, dis-le et propose une hypothèse prudente.
- Pour les actions citées, rappelle que le consensus des analystes n'est pas une garantie.
- Termine par une ligne « À vérifier » (taux, plafonds, avis d'un conseiller agréé si montant important).
- Format : Markdown simple (titres ##, listes -, gras **), 350 mots maximum sauf demande contraire.`;

export function buildPrompt(question, contexte) {
  const q = String(question || '').slice(0, 2000).trim() || 'Que dois-je faire de mon argent ce mois-ci ?';
  return `Question : ${q}\n\nContexte (données de l'application, montants en euros) :\n${JSON.stringify(contexte || {}).slice(0, 14000)}`;
}

// Requête HTTP pour un fournisseur → { url, init }
export function buildRequest(fournisseur, { cle, modele, systeme = SYSTEME, prompt, maxTokens = 1400, temperature = 0.4 }) {
  const f = FOURNISSEURS[fournisseur];
  if (!f) throw new Error('Fournisseur inconnu');
  const model = modele || f.modele;
  if (fournisseur === 'gemini') {
    return { url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      init: { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cle },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: systeme }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature, maxOutputTokens: maxTokens } }) } };
  }
  const url = fournisseur === 'groq' ? 'https://api.groq.com/openai/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
  return { url, init: { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cle}`, ...(fournisseur === 'openrouter' ? { 'X-Title': 'Cockpit' } : {}) },
    body: JSON.stringify({ model, temperature, max_tokens: maxTokens, messages: [{ role: 'system', content: systeme }, { role: 'user', content: prompt }] }) } };
}

// Lit la réponse JSON d'un fournisseur → texte (ou lève une erreur lisible)
export function parseResponse(fournisseur, status, j) {
  const err = (j && (j.error && (j.error.message || j.error)) ) || '';
  if (status === 401 || status === 403 || (status === 400 && /api[_ ]?key/i.test(String(err)))) throw new Error('Clé refusée par le fournisseur (vérifie-la ou recrée-la).');
  if (status === 429) throw new Error('Limite gratuite atteinte pour le moment : réessaie dans une minute.');
  if (status >= 400) throw new Error(`Le fournisseur a répondu ${status}${err ? ' : ' + String(err).slice(0, 160) : ''}`);
  let text = '';
  if (fournisseur === 'gemini') text = ((((j || {}).candidates || [])[0] || {}).content || { parts: [] }).parts.map((p) => p.text || '').join('');
  else text = ((((j || {}).choices || [])[0] || {}).message || {}).content || '';
  if (!text.trim()) throw new Error('Réponse vide du fournisseur.');
  return text.trim();
}

export const cleValide = (fournisseur, cle) => {
  const c = String(cle || '').trim();
  if (c.length < 20 || c.length > 300 || /\s/.test(c)) return false;
  if (fournisseur === 'gemini') return /^AIza/.test(c);
  if (fournisseur === 'groq') return /^gsk_/.test(c);
  if (fournisseur === 'openrouter') return /^sk-or-/.test(c);
  return false;
};
