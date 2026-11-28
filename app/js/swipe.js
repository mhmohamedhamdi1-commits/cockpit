// Glisser pour supprimer (comme WhatsApp / Mail) : on fait glisser une ligne vers la droite ou vers la gauche, le bouton rouge
// « Supprimer » apparaît ; un appui dessus supprime, un message « Annuler » permet de revenir en arrière.
// Fonctionne au doigt (iPhone) et à la souris. Un simple appui sur la ligne l'ouvre toujours normalement.
import { h, icon } from './util.js';
import { ops, upsert, del, isMine } from './state.js';
import { toast } from './ui.js';

const OPEN = 96, TRIGGER = 56;
let openRow = null;
export function closeSwipe() {
  if (!openRow) return;
  openRow.classList.remove('swiped'); openRow.style.transform = ''; openRow = null;
}
document.addEventListener('pointerdown', (e) => { if (openRow && !openRow.contains(e.target)) closeSwipe(); }, true);
document.addEventListener('scroll', () => closeSwipe(), true);

// tr : la ligne ; onDelete : async () => void ; label : texte du bouton
export function swipeDelete(tr, { onDelete, label = 'Supprimer' } = {}) {
  if (tr.dataset.swipe) return tr;
  tr.dataset.swipe = '1';
  tr.classList.add('swipe-row');
  const mk = (side) => {
    const b = h('button', { type: 'button', class: 'swipe-del ' + side, tabindex: -1, 'aria-label': label + ' cette opération' }, icon('trash', 18), label);
    b.addEventListener('click', async (e) => { e.stopPropagation(); e.preventDefault(); closeSwipe(); await onDelete(); });
    return b;
  };
  const left = mk('left'), right = mk('right');
  tr.append(left, right);
  let x0 = 0, y0 = 0, dx = 0, mode = null, id = null, base = 0, suppress = false;
  tr.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.target.closest && e.target.closest('button, a, input, select, textarea'))) return;
    x0 = e.clientX; y0 = e.clientY; dx = 0; mode = null; id = e.pointerId; base = tr.classList.contains('swiped') ? Number(tr.dataset.off || 0) : 0;
  });
  tr.addEventListener('pointermove', (e) => {
    if (id !== e.pointerId) return;
    const mx = e.clientX - x0, my = e.clientY - y0;
    if (!mode) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      mode = Math.abs(mx) > Math.abs(my) * 1.4 ? 'h' : 'v';
      if (mode === 'h') { if (openRow && openRow !== tr) closeSwipe(); tr.classList.add('dragging'); try { tr.setPointerCapture(e.pointerId); } catch { /* ignoré */ } }
    }
    if (mode !== 'h') return;
    e.preventDefault();
    dx = Math.max(-OPEN - 24, Math.min(OPEN + 24, base + mx));
    tr.style.transform = `translateX(${dx}px)`;
    tr.classList.toggle('show-left', dx > 0); tr.classList.toggle('show-right', dx < 0);
  });
  const end = (e) => {
    if (id !== e.pointerId) return;
    id = null;
    if (mode === 'h') {
      suppress = true; setTimeout(() => { suppress = false; }, 350);
      tr.classList.remove('dragging');
      if (Math.abs(dx) >= TRIGGER) { const off = dx > 0 ? OPEN : -OPEN; tr.style.transform = `translateX(${off}px)`; tr.dataset.off = String(off); tr.classList.add('swiped'); openRow = tr; }
      else { tr.style.transform = ''; tr.classList.remove('swiped', 'show-left', 'show-right'); if (openRow === tr) openRow = null; }
    }
    mode = null;
  };
  tr.addEventListener('pointerup', end); tr.addEventListener('pointercancel', end);
  // un glissement ne doit pas ouvrir l'opération ; une ligne ouverte se referme au lieu de s'ouvrir
  tr.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('.swipe-del')) return;   // le bouton Supprimer gère son propre appui
    if (suppress) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    if (tr.classList.contains('swiped')) { e.stopImmediatePropagation(); e.preventDefault(); closeSwipe(); }
  }, true);
  return tr;
}

// Suppression d'une opération avec « Annuler » (l'opération est recréée à l'identique)
export async function deleteTx(t) {
  const item = { date: t.date, activite: t.activite, sens: t.sens, categorie: t.categorie, detail: t.detail, libelle: t.libelle, montant: t.montant, devise: t.devise, taux: t.taux, nature: t.nature, tiers: t.tiers, lot: t.lot, periode: t.periode, ref: t.ref, note: t.note, projetId: t.projetId || '' };
  if (!(await ops([del('tx', t.id)]))) return;
  toast('Opération supprimée', 'ok', 7000, { label: 'Annuler', onClick: async () => { await ops([upsert('tx', item)], 'Opération rétablie'); } });
}
// Ligne d'opération qu'on peut glisser pour supprimer (les opérations d'un projet partagé en lecture seule ne se suppriment pas)
export function swipeTxRow(tr, t) { return isMine(t) ? swipeDelete(tr, { onDelete: () => deleteTx(t) }) : tr; }
