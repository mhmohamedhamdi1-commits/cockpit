// Edge Function « conseil » : assistant IA (conseils personnalisés) avec la clé gratuite de l'utilisateur (Gemini, Groq ou OpenRouter).
// La clé est stockée dans ia_config (colonne illisible depuis l'application) et n'est utilisée que côté serveur.
// Le contexte envoyé à l'IA est un résumé chiffré préparé par l'application (aucun nom, e-mail ni libellé d'opération).
// Réservée aux utilisateurs connectés avec MFA ; 60 questions par jour et par compte.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { FOURNISSEURS, buildPrompt, buildRequest, parseResponse, cleValide } from '../_shared/ia.js';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('CK_SERVICE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const APP_URL = (Deno.env.get('APP_URL') || '').replace(/\/$/, '');
const ORIGINS = (Deno.env.get('APP_ORIGINS') || APP_URL).split(',').filter(Boolean);
const cors = (req: Request) => {
  const o = req.headers.get('origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) || o.startsWith('http://localhost') ? o : (ORIGINS[0] || '*'), 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
};
const LIMITE_JOUR = 60;

async function callAi(fournisseur: string, cle: string, modele: string, prompt: string, maxTokens = 1400) {
  const { url, init } = buildRequest(fournisseur, { cle, modele, prompt, maxTokens });
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(55000) });
  const j = await r.json().catch(() => ({}));
  return parseResponse(fournisseur, r.status, j);
}

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...h, 'Content-Type': 'application/json' } });
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json({ error: 'non autorisé' }, 401);
  const { data: u, error } = await admin.auth.getUser(jwt);
  if (error || !u.user) return json({ error: 'session invalide' }, 401);
  let aal = '';
  try { aal = JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal; } catch { /* */ }
  if (aal !== 'aal2') return json({ error: 'MFA requise' }, 403);
  const uid = u.user.id;
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === 'status') {
      const { data } = await admin.from('ia_config').select('fournisseur,modele,a_cle,maj').eq('user_id', uid).maybeSingle();
      return json({ config: data || null, fournisseurs: FOURNISSEURS });
    }
    if (body.action === 'save') {
      const f = String(body.fournisseur || ''), cle = String(body.cle || '').trim(), modele = String(body.modele || '').trim().slice(0, 120);
      if (!FOURNISSEURS[f as keyof typeof FOURNISSEURS]) return json({ error: 'Fournisseur inconnu' }, 400);
      if (!cleValide(f, cle)) return json({ error: 'Cette clé ne ressemble pas à une clé ' + FOURNISSEURS[f as keyof typeof FOURNISSEURS].label }, 400);
      await callAi(f, cle, modele, 'Réponds uniquement : OK', 20);   // la clé est testée avant d'être enregistrée
      const { error: e } = await admin.from('ia_config').upsert({ user_id: uid, fournisseur: f, modele, cle, maj: new Date().toISOString() });
      if (e) throw e;
      return json({ ok: true });
    }
    if (body.action === 'delete') { await admin.from('ia_config').delete().eq('user_id', uid); return json({ ok: true }); }
    if (body.action === 'ask') {
      const { data: c } = await admin.from('ia_config').select('fournisseur,modele,cle').eq('user_id', uid).maybeSingle();
      if (!c || !c.cle) return json({ error: 'Aucune clé d’IA enregistrée : ajoute ta clé gratuite dans l’onglet Assistant IA.' }, 400);
      const jour = new Date().toISOString().slice(0, 10), k = `ia:${uid}:${jour}`;
      const { data: cnt } = await admin.from('reco_cache').select('data').eq('cle', k).maybeSingle();
      const n = Number(cnt && cnt.data && cnt.data.n) || 0;
      if (n >= LIMITE_JOUR) return json({ error: `Limite de ${LIMITE_JOUR} questions par jour atteinte.` }, 429);
      await admin.from('reco_cache').upsert({ cle: k, data: { n: n + 1 }, maj: new Date().toISOString() });
      if (!n) await admin.from('reco_cache').delete().like('cle', `ia:${uid}:%`).neq('cle', k);   // compteurs des jours précédents
      const texte = await callAi(c.fournisseur, c.cle, c.modele, buildPrompt(body.question, body.contexte));
      return json({ texte, fournisseur: c.fournisseur, modele: c.modele || FOURNISSEURS[c.fournisseur as keyof typeof FOURNISSEURS].modele });
    }
    return json({ error: 'action inconnue' }, 400);
  } catch (e) { console.error(e); return json({ error: (e as Error).message }, 500); }
});
