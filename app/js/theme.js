// Apparence : mode (automatique / clair / sombre), thèmes de couleur « à la Revolut », et mode présentation (montants masqués).
// Les variables de couleur de chaque thème sont dans css/revolut.css (sélecteurs :root[data-tc="…"]) ; ce fichier ne fait que poser
// les attributs data-theme / data-tc, la couleur de la barre du navigateur (meta theme-color) et dessiner le sélecteur de thèmes.
// css/boot.js pose les mêmes attributs avant le premier affichage (pas de flash).
import { h, icon } from './util.js';
import { S, savePrefs, emit, isSimple } from './state.js';
import { setPrivacy, isPrivate } from './privacy.js';

// aperçus du sélecteur ; doit rester identique à css/revolut.css (vérifié par tests/ui-design.mjs)
export const THEMES = [
  {
    "id": "classique",
    "label": "Classique",
    "desc": "Noir et bleu, comme Revolut",
    "accent": [
      "#0666EB",
      "#4D9BFF"
    ],
    "primary": [
      "#191C1F",
      "#FFFFFF"
    ],
    "primaryInk": [
      "#FFFFFF",
      "#0A0A0A"
    ],
    "hero": null
  },
  {
    "id": "minuit",
    "label": "Minuit",
    "desc": "Noir profond, écran OLED",
    "accent": [
      "#2F6BFF",
      "#6EA2FF"
    ],
    "primary": [
      "#0B1B3F",
      "#FFFFFF"
    ],
    "primaryInk": [
      "#FFFFFF",
      "#0A0A0A"
    ],
    "hero": [
      "#13244F",
      "#02040A"
    ]
  },
  {
    "id": "ocean",
    "label": "Océan",
    "desc": "Bleu turquoise",
    "accent": [
      "#0A84C6",
      "#38BDF8"
    ],
    "primary": [
      "#0A74B3",
      "#38BDF8"
    ],
    "primaryInk": [
      "#FFFFFF",
      "#00121F"
    ],
    "hero": [
      "#0EA5E9",
      "#1D4ED8"
    ]
  },
  {
    "id": "foret",
    "label": "Forêt",
    "desc": "Vert profond",
    "accent": [
      "#0F9D6B",
      "#34D399"
    ],
    "primary": [
      "#0B7A55",
      "#34D399"
    ],
    "primaryInk": [
      "#FFFFFF",
      "#00150D"
    ],
    "hero": [
      "#10B981",
      "#065F46"
    ]
  },
  {
    "id": "violet",
    "label": "Violet",
    "desc": "Violet électrique",
    "accent": [
      "#7C3AED",
      "#A78BFA"
    ],
    "primary": [
      "#6D28D9",
      "#A78BFA"
    ],
    "primaryInk": [
      "#FFFFFF",
      "#13063A"
    ],
    "hero": [
      "#8B5CF6",
      "#4338CA"
    ]
  },
  {
    "id": "corail",
    "label": "Corail",
    "desc": "Rouge orangé chaleureux",
    "accent": [
      "#F0503C",
      "#FB7A68"
    ],
    "primary": [
      "#E8412B",
      "#FB7A68"
    ],
    "primaryInk": [
      "#FFFFFF",
      "#2A0A04"
    ],
    "hero": [
      "#FF7A59",
      "#E11D48"
    ]
  },
  {
    "id": "graphite",
    "label": "Graphite",
    "desc": "Gris sobre",
    "accent": [
      "#4B5563",
      "#9CA3AF"
    ],
    "primary": [
      "#374151",
      "#D1D5DB"
    ],
    "primaryInk": [
      "#FFFFFF",
      "#111827"
    ],
    "hero": [
      "#4B5563",
      "#111827"
    ]
  }
];
export const MODES = [{ id: 'auto', label: 'Automatique', desc: 'Suit ton appareil' }, { id: 'light', label: 'Clair', desc: 'Fond blanc' }, { id: 'dark', label: 'Sombre', desc: 'Fond noir' }];
export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

const mq = window.matchMedia('(prefers-color-scheme: dark)');
export const resolvedMode = () => (S.theme === 'dark' || (S.theme !== 'light' && mq.matches) ? 'dark' : 'light');

// Pose le mode, le thème de couleur et la couleur de la barre du navigateur
export function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = resolvedMode();
  root.dataset.tc = themeById(S.themeColor).id;
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim() || (resolvedMode() === 'dark' ? '#000000' : '#f7f7f7');
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.removeAttribute('media'); m.setAttribute('content', bg); });
}
mq.addEventListener('change', () => { if (S.theme === 'auto' || !S.theme) applyAppearance(); });
export function setMode(id) { S.theme = id; savePrefs(); applyAppearance(); }
export function setThemeColor(id) { S.themeColor = themeById(id).id; savePrefs(); applyAppearance(); }

// ---------- mode présentation ----------
export function applyPrivacy() { setPrivacy(!!S.privacy); syncEyeButtons(); }
export function togglePrivacy() { S.privacy = !S.privacy; savePrefs(); applyPrivacy(); }
const eyeLabel = () => (isPrivate() ? 'Afficher les montants' : 'Masquer les montants (présentation)');
export function syncEyeButtons() {
  document.querySelectorAll('[data-eye]').forEach((b) => {
    if (b.dataset.hero) b.replaceChildren(h('span', { class: 'circ' }, icon(isPrivate() ? 'eyeoff' : 'eye', 24)), h('span', null, isPrivate() ? 'Afficher' : 'Masquer'));
    else b.replaceChildren(icon(isPrivate() ? 'eyeoff' : 'eye', +(b.dataset.size || 20)), ...(b.dataset.label ? [h('span', null, isPrivate() ? 'Afficher' : 'Masquer')] : []));
    b.title = eyeLabel(); b.setAttribute('aria-label', eyeLabel()); b.setAttribute('aria-pressed', String(isPrivate()));
    b.classList.toggle('on', isPrivate());
  });
}
// Bouton œil (barre du haut, héros de l'accueil…)
export function eyeButton({ cls = 'iconbtn', size = 20, label = false, hero = false } = {}) {
  const b = h('button', { type: 'button', class: cls, 'data-eye': '1', 'data-size': String(size), ...(label ? { 'data-label': '1' } : {}), ...(hero ? { 'data-hero': '1' } : {}) });
  b.addEventListener('click', togglePrivacy);
  if (hero) b.append(h('span', { class: 'circ' }, icon(isPrivate() ? 'eyeoff' : 'eye', 24)), h('span', null, isPrivate() ? 'Afficher' : 'Masquer'));
  else b.append(icon(isPrivate() ? 'eyeoff' : 'eye', size), ...(label ? [h('span', null, isPrivate() ? 'Afficher' : 'Masquer')] : []));
  b.title = eyeLabel(); b.setAttribute('aria-label', eyeLabel()); b.setAttribute('aria-pressed', String(isPrivate()));
  b.classList.toggle('on', isPrivate());
  return b;
}

// ---------- sélecteur d'apparence (Paramètres) ----------
function modePreview(id) {
  const half = (c) => h('i', { class: 'mp-half', style: { background: c === 'dark' ? '#000' : '#f7f7f7' } }, h('b', { style: { background: c === 'dark' ? '#1c1d1f' : '#fff' } }), h('b', { class: 's', style: { background: c === 'dark' ? '#1c1d1f' : '#fff' } }));
  return h('span', { class: 'mode-prev' }, id === 'auto' ? [half('light'), half('dark')] : [half(id)]);
}
function themePreview(t) {
  const dark = resolvedMode() === 'dark', i = dark ? 1 : 0;
  const bg = dark ? '#000' : '#f7f7f7', card = dark ? '#17181a' : '#fff';
  const hero = t.hero ? `linear-gradient(135deg, ${t.hero[0]}, ${t.hero[1]})` : card;
  return h('span', { class: 'tc-prev', style: { background: bg } },
    h('span', { class: 'tc-hero', style: { background: hero } }, h('b', { style: { background: t.hero ? 'rgba(255,255,255,.9)' : (dark ? '#fff' : '#191c1f') } }), h('b', { class: 's', style: { background: t.hero ? 'rgba(255,255,255,.5)' : (dark ? '#8b8d91' : '#a0a3a8') } })),
    h('span', { class: 'tc-row' }, h('i', { style: { background: t.accent[i] } }), h('i', { class: 'pill', style: { background: t.primary[i] } })));
}
export function appearanceBlock() {
  const root = h('div', { class: 'appearance' });
  const draw = () => {
    const ui = isSimple() ? 'simple' : 'complet';
    root.replaceChildren(
      h('div', { class: 'ap-title' }, 'Affichage'),
      h('div', { class: 'ui-grid', role: 'radiogroup', 'aria-label': 'Affichage' }, [['simple', 'Simple', 'L’essentiel sur chaque écran, les analyses détaillées repliées (recommandé)'], ['complet', 'Complet', 'Toutes les analyses, filtres et réglages visibles']].map(([id, label, desc]) => {
        const b = h('button', { type: 'button', class: 'ui-tile' + (ui === id ? ' on' : ''), role: 'radio', 'aria-checked': String(ui === id), 'data-ui': id }, h('b', null, label), h('small', null, desc));
        b.addEventListener('click', () => { S.uiMode = id; savePrefs(); document.documentElement.dataset.ui = id; emit(); });
        return b;
      })),
      h('div', { class: 'ap-title' }, 'Mode'),
      h('div', { class: 'mode-grid', role: 'radiogroup', 'aria-label': 'Mode d’affichage' }, MODES.map((m) => {
        const on = (S.theme || 'auto') === m.id;
        const b = h('button', { type: 'button', class: 'mode-tile' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on), 'data-mode': m.id }, modePreview(m.id), h('b', null, m.label), h('small', null, m.desc));
        b.addEventListener('click', () => { setMode(m.id); draw(); });
        return b;
      })),
      h('div', { class: 'ap-title' }, 'Thème de couleur'),
      h('div', { class: 'tc-grid', role: 'radiogroup', 'aria-label': 'Thème de couleur' }, THEMES.map((t) => {
        const on = themeById(S.themeColor).id === t.id;
        const b = h('button', { type: 'button', class: 'tc-card' + (on ? ' on' : ''), role: 'radio', 'aria-checked': String(on), 'data-tc': t.id }, themePreview(t),
          h('span', { class: 'tc-name' }, h('b', null, t.label), on ? icon('check', 15) : null), h('small', null, t.desc));
        b.addEventListener('click', () => { setThemeColor(t.id); draw(); });
        return b;
      })));
  };
  draw();
  return root;
}
