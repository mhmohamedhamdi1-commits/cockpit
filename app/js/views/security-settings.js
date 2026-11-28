// Paramètres › « Verrouillage et session » : Face ID / Touch ID / Windows Hello / code de l'appareil pour ouvrir l'application.
import { h, icon, clear, append } from '../util.js';
import { emit } from '../state.js';
import { modal, field, select, toast } from '../ui.js';
import { sb } from '../supa.js';
import { webauthnSupported, platformAuthAvailable, biometricName, lockConfig, lockEnabled, enableLock, disableLock, setLockDelay, lockNow, DELAYS, faceIdOffer } from '../lock.js';

const cancelled = (e) => /NotAllowed|cancel|abort|timed out/i.test(String(e && (e.name + e.message)));

export function securityCard() {
  const box = h('div', { class: 'stack' }, h('div', { class: 'muted' }, 'Chargement…'));
  const card = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Verrouillage et session'), h('span', { class: 'sub' }, 'ouvrir Cockpit avec ta biométrie, sans code à chaque fois')), box);
  (async () => {
    const supported = webauthnSupported(), platform = supported && await platformAuthAvailable();
    clear(box);
    const bio = biometricName(), cfg = lockConfig(), on = lockEnabled();
    const info = h('div', { class: 'infobox' }, `Une fois connecté (mot de passe + code, une seule fois), cet appareil garde ta session : plus de code à 6 chiffres à chaque ouverture. Pour que personne d’autre ne puisse ouvrir l’application sur ton téléphone ou ton PC, active le verrouillage : ${bio} (ou le code de l’appareil) est alors demandé à l’ouverture.`);
    if (!supported) { append(box, [info, h('div', { class: 'note' }, 'Ce navigateur ne gère pas la biométrie : utilise Safari (iPhone), Edge ou Chrome à jour pour activer le verrouillage.')]); return; }
    append(box, [info,
      h('label', { class: 'tg' }, h('span', null, `Verrouiller Cockpit avec ${bio}`), (() => {
        const t = h('button', { type: 'button', class: 'toggle' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(on) });
        t.addEventListener('click', async () => {
          if (!t.classList.contains('on')) {
            try { await enableLock({ delay: cfg.delay }); toast(`Verrouillage activé : ${bio} sera demandé à l’ouverture.`); emit(); } catch (e) { toast(cancelled(e) ? 'Activation annulée.' : (e.message || 'Impossible d’activer le verrouillage'), 'error'); }
          } else { disableLock(); toast('Verrouillage désactivé'); emit(); }
        });
        return t;
      })()),
      ...(on ? [field('Quand verrouiller', (() => { const s = select(DELAYS.map((d) => ({ value: String(d.value), label: d.label })), String(cfg.delay)); s.addEventListener('change', () => { setLockDelay(Number(s.value)); toast('Réglage enregistré'); }); return s; })(), 'Délai passé en arrière-plan avant de redemander la vérification'),
        h('div', { class: 'row-actions' }, h('button', { class: 'btn', onClick: () => lockNow() }, icon('key', 16), 'Verrouiller maintenant'))] : []),
      !platform ? h('div', { class: 'note' }, 'Aucun capteur biométrique détecté : l’appareil utilisera son code ou une clé de sécurité.') : null,
      h('div', { class: 'note' }, 'Le verrouillage protège l’appareil (comme une application bancaire). La connexion elle-même reste protégée par le mot de passe + le code de sécurité. Le verrouillage est propre à chaque appareil.'),
      h('div', { class: 'row-actions' }, h('button', { class: 'btn ghost', onClick: async () => { await sb.auth.signOut({ scope: 'others' }); toast('Déconnecté des autres appareils'); } }, 'Déconnecter mes autres appareils'))]);
  })();
  return card;
}

// Proposition unique après une connexion par code : « Verrouiller avec Face ID ? »
export async function maybeOfferFaceId() {
  if (!faceIdOffer.due() || !webauthnSupported()) return;
  if (!(await platformAuthAvailable()) || lockEnabled()) { faceIdOffer.dismiss(); return; }
  const bio = biometricName();
  const m = modal({ title: `Ouvrir Cockpit avec ${bio} ?`, width: 460, body: [h('p', { class: 'sec' }, `Tu viens de saisir ton code de sécurité : cet appareil garde ta session, tu n’auras plus à le refaire. Active ${bio} pour que personne d’autre ne puisse ouvrir l’application sur cet appareil.`)],
    footer: [h('button', { class: 'btn ghost', onClick: () => { faceIdOffer.dismiss(); m.close(); } }, 'Plus tard'), h('span', { class: 'sp' }),
      h('button', { class: 'btn primary lg', onClick: async () => {
        try { await enableLock({ delay: 1 }); faceIdOffer.dismiss(); toast(`${bio} activé`); m.close(); } catch (e) { toast(cancelled(e) ? 'Activation annulée.' : (e.message || 'Impossible d’activer'), 'error'); }
      } }, icon('key', 16), `Activer ${bio}`)] });
}
