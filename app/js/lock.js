// Face ID / Touch ID / Windows Hello / code de l'appareil.
//   1. Verrouillage de l'application (local) : à chaque ouverture (ou retour après un délai), l'écran est masqué jusqu'à la
//      vérification biométrique (WebAuthn, « vérification de l'utilisateur » obligatoire : l'appareil demande Face ID, sinon le code).
//      La session reste ouverte sur l'appareil : plus de mot de passe ni de code MFA à chaque fois.
//   Pourquoi pas Face ID à la place du code MFA lors de la connexion ? Supabase (offre gratuite) n'active ni les passkeys ni le
//   facteur WebAuthn : le code à 6 chiffres reste le 2ᵉ facteur serveur, demandé UNE fois par appareil (la session est conservée).
// Limite assumée : le verrouillage est une barrière locale (comme le verrouillage d'une appli bancaire), pas une preuve côté serveur.
import { h, icon, clear } from './util.js';
import { ED } from './edition.js';
import { sb } from './supa.js';

const KEY = 'cockpit.lock.v1';
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));

export const webauthnSupported = () => !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
export async function platformAuthAvailable() {
  try { return webauthnSupported() && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; }
}
// Nom de la méthode selon l'appareil
export function biometricName() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return 'Face ID';
  if (/Android/.test(ua)) return 'l’empreinte ou le code de l’appareil';
  if (/Windows/.test(ua)) return 'Windows Hello';
  if (/Mac/.test(ua)) return 'Touch ID';
  return 'la biométrie de l’appareil';
}

// ---------------------------------------------------------------------------------------------
// Verrouillage local
// ---------------------------------------------------------------------------------------------
export const DELAYS = [{ value: 0, label: 'À chaque ouverture' }, { value: 1, label: 'Après 1 minute' }, { value: 5, label: 'Après 5 minutes' }, { value: 15, label: 'Après 15 minutes' }, { value: 60, label: 'Après 1 heure' }];
export function lockConfig() {
  try { return { enabled: false, credId: '', delay: 1, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { enabled: false, credId: '', delay: 1 }; }
}
const saveConfig = (c) => localStorage.setItem(KEY, JSON.stringify(c));
export const lockEnabled = () => { const c = lockConfig(); return !!(c.enabled && c.credId && webauthnSupported()); };

// Active le verrouillage : crée une clé d'accès locale protégée par la biométrie de l'appareil
export async function enableLock({ delay = 1 } = {}) {
  if (!webauthnSupported()) throw new Error('Ce navigateur ne gère pas la biométrie (WebAuthn).');
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rnd(32), rp: { name: ED.name, id: location.hostname },
    user: { id: rnd(16), name: 'cockpit-verrou', displayName: ED.name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    timeout: 60000, attestation: 'none' } });
  if (!cred) throw new Error('Activation annulée.');
  saveConfig({ enabled: true, credId: b64(cred.rawId), delay });
  touch();
}
export function disableLock() { saveConfig({ enabled: false, credId: '', delay: lockConfig().delay }); hideLock(); }
export function setLockDelay(delay) { saveConfig({ ...lockConfig(), delay }); }

// Demande la biométrie (Face ID, sinon code de l'appareil). Renvoie true si l'utilisateur est vérifié.
export async function verifyBiometric() {
  const c = lockConfig();
  const got = await navigator.credentials.get({ publicKey: {
    challenge: rnd(32), rpId: location.hostname, userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: unb64(c.credId), transports: ['internal', 'hybrid'] }] } });
  return !!got;
}

// ---------- écran de verrouillage ----------
let overlay = null, locked = false, waiters = [];
const appEl = () => document.getElementById('app');
export const isLocked = () => locked;
function hideLock() {
  locked = false;
  if (overlay) { overlay.remove(); overlay = null; }
  const a = appEl(); if (a) { a.removeAttribute('inert'); a.removeAttribute('aria-hidden'); }
  document.documentElement.classList.remove('is-locked');
  touch();
  const w = waiters; waiters = []; w.forEach((f) => f());
}
async function attempt(status, btn) {
  status.textContent = ''; btn.disabled = true;
  try { if (await verifyBiometric()) { hideLock(); return; } status.textContent = 'Vérification annulée.'; }
  catch (e) { status.textContent = /NotAllowed|cancel|abort|timed out/i.test(String(e && (e.name + e.message))) ? 'Vérification annulée ou expirée : touche le bouton pour réessayer.' : `Vérification impossible (${(e && e.message) || e}).`; }
  btn.disabled = false;
}
export function showLock({ auto = true } = {}) {
  if (locked || !lockEnabled()) return;
  locked = true;
  document.documentElement.classList.add('is-locked');
  const a = appEl(); if (a) { a.setAttribute('inert', ''); a.setAttribute('aria-hidden', 'true'); }
  const status = h('div', { class: 'err', role: 'status' });
  const btn = h('button', { class: 'btn primary lg', type: 'button', style: { justifyContent: 'center' } }, icon('key', 18), `Déverrouiller avec ${biometricName()}`);
  btn.addEventListener('click', () => attempt(status, btn));
  const out = h('button', { class: 'btn ghost sm', type: 'button', onClick: async () => {
    if (!confirm('Utiliser le mot de passe : tu seras déconnecté de cet appareil et devras te reconnecter (mot de passe + code ou Face ID). Continuer ?')) return;
    disableLock(); try { await sb.auth.signOut(); } catch { /* hors ligne */ } location.reload();
  } }, 'Utiliser mon mot de passe');
  overlay = h('div', { class: 'lockscreen', role: 'dialog', 'aria-modal': 'true', 'aria-label': ED.name + ' verrouillé' },
    h('div', { class: 'lockcard' }, h('div', { class: 'brand' }, h('div', { class: 'logo' }, icon(ED.glyph, 17)), ED.name),
      h('h1', null, ED.name + ' est verrouillé'), h('p', { class: 'sec' }, `Vérifie ton identité avec ${biometricName()} (ou le code de l’appareil) pour ouvrir l’application.`), btn, status, out));
  document.body.append(overlay);
  if (auto) setTimeout(() => attempt(status, btn), 250);
}
// Résout quand l'application est déverrouillée (immédiatement si le verrou est désactivé)
export function whenUnlocked() { return locked ? new Promise((r) => waiters.push(r)) : Promise.resolve(); }

// ---------- quand verrouiller ----------
let hiddenAt = 0;
function touch() { try { sessionStorage.setItem('cockpit.lock.last', String(Date.now())); } catch { /* */ } }
export function lockNow() { if (lockEnabled()) showLock({ auto: false }); }
// Au démarrage : verrouille si l'activation est faite et que la dernière activité date de plus que le délai
export function initLock() {
  if (!lockEnabled()) return;
  const last = Number(sessionStorage.getItem('cockpit.lock.last') || 0);
  const delay = lockConfig().delay * 60000;
  if (!last || Date.now() - last >= delay) showLock({ auto: true });
  document.addEventListener('visibilitychange', () => {
    if (!lockEnabled()) return;
    if (document.visibilityState === 'hidden') hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt >= lockConfig().delay * 60000) showLock({ auto: true });
    if (document.visibilityState === 'visible') hiddenAt = 0;
  });
  ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { if (!locked) touch(); }, { passive: true }));
}

// Proposition unique (après une connexion par code) d'activer le verrouillage Face ID
export const faceIdOffer = { due: () => localStorage.getItem('cockpit.faceid.offer') === '1', set: () => localStorage.setItem('cockpit.faceid.offer', '1'), clear: () => localStorage.removeItem('cockpit.faceid.offer'), dismiss: () => localStorage.setItem('cockpit.faceid.offer', 'x') };
