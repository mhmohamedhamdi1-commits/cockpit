// Mode « présentation » : masque TOUS les montants affichés (€, MAD, $, £, CHF, nombres des tableaux, KPI et axes de graphiques).
// Principe : les nœuds de texte contenant un montant sont remplacés par « •••• » (l'original est gardé en mémoire et restitué à l'identique
// quand on réaffiche). Un MutationObserver traite aussi tout ce qui est ajouté plus tard : écrans redessinés, fenêtres, infobulles de
// graphiques, notifications. Les pourcentages, dates et libellés restent lisibles.
const MASK = '••••';
const CUR = '(?:€|MAD|DH|\\$|£|CHF|EUR|USD|GBP)';
const SEP = '[\\s\\u00a0\\u202f.,\']';
// « 4 700 € », « −12,50 MAD », « 1 000 k€ », « € 12 », « $1,000.50 » : un nombre accolé à une devise (avant ou après)
const RX_MONEY = new RegExp(`(?:${CUR}\\s?[+\\-−–]?\\d(?:${SEP}*\\d)*|[+\\-−–]?\\d(?:${SEP}*\\d)*\\s?[kKM]?\\s?${CUR}(?![A-Za-z]))`, 'g');
const RX_CORE = /\d(?:[\s  .,']*\d)*/;
// Nombres sans devise dans les cellules « numériques » (tableaux, KPI) : milliers, décimales ou 4 chiffres et plus, jamais les pourcentages ni les années
const RX_BARE = /(?<![\d/])(?:\d{1,3}(?:[\s  .]\d{3})+(?:,\d+)?|\d+,\d{1,2}|\d{4,})(?![\d/])(?!\s?%)/g;
const YEAR = /^(19|20)\d{2}$/;
// Axes de graphiques : « 28 k », « 1,9 M », « 625 k », « 0 » (les années restent)
const RX_AXIS = /^[−+\-]?\d[\d.,\s  ]*\s?[kM]?$/;
// Éléments dont tout nombre est un montant même sans symbole de devise
export const NUM_SEL = '.num, .kpi .v, .cashrow .v, .vl, td.num, table.rent td, .hero-amount, .legendv b, .hnext .gain';
const SKIP_SEL = 'script, style, textarea, noscript, [data-nopriv]';
const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];

const maskCore = (s) => s.replace(RX_MONEY, (m) => m.replace(RX_CORE, (c) => MASK + (/\s$/.test(c) ? ' ' : '')));
const maskBare = (s) => s.replace(RX_BARE, (m) => (YEAR.test(m) ? m : MASK));

let on = false, obs = null;
const TEXT = new Map();        // nœud de texte -> texte d'origine
const SHOWN = new Map();       // nœud de texte -> texte masqué que nous y avons écrit
const ATTR = new Map();        // élément -> { attribut: valeur d'origine }

function maskedValue(node) {
  const v = node.nodeValue;
  if (!v || !/\d/.test(v)) return v;
  const p = node.parentElement;
  if (!p || p.closest(SKIP_SEL)) return v;
  let out = maskCore(v);
  if (p.closest(NUM_SEL)) out = maskBare(out);
  if (p.closest('svg') && p.closest('.chart') && RX_AXIS.test(v.trim()) && !YEAR.test(v.trim())) out = MASK;
  return out;
}
function maskNode(node) {
  const out = maskedValue(node);
  if (out !== node.nodeValue) { TEXT.set(node, node.nodeValue); SHOWN.set(node, out); node.nodeValue = out; }
}
function maskAttrs(el) {
  if (!el.getAttribute || el.closest(SKIP_SEL)) return;
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v && /\d/.test(v)) {
      const out = maskCore(v);
      if (out !== v) { const m = ATTR.get(el) || {}; if (!(a in m)) m[a] = v; ATTR.set(el, m); el.setAttribute(a, out); }
    }
  }
}
function walk(root) {
  if (!root) return;
  if (root.nodeType === 3) { maskNode(root); return; }
  if (root.nodeType !== 1) return;
  if (root.matches && root.matches(SKIP_SEL)) return;
  maskAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === 1 && n.matches(SKIP_SEL) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let n;
  while ((n = w.nextNode())) { if (n.nodeType === 3) maskNode(n); else maskAttrs(n); }
}
function onMutations(list) {
  for (const m of list) {
    if (m.type === 'characterData') {
      const n = m.target;
      if (SHOWN.get(n) === n.nodeValue) continue;           // c'est notre propre écriture
      TEXT.delete(n); SHOWN.delete(n); maskNode(n);
    } else if (m.type === 'attributes') {
      const el = m.target, saved = ATTR.get(el);
      if (saved && saved[m.attributeName] != null && el.getAttribute(m.attributeName) === maskCore(saved[m.attributeName])) continue;
      if (saved) delete saved[m.attributeName];
      maskAttrs(el);
    } else m.addedNodes.forEach(walk);
  }
}

export const isPrivate = () => on;
export function setPrivacy(value) {
  value = !!value;
  document.body.classList.toggle('privacy', value);
  document.documentElement.dataset.privacy = value ? '1' : '';
  if (value === on) return;
  on = value;
  if (on) {
    walk(document.body);
    obs = new MutationObserver(onMutations);
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  } else {
    if (obs) { obs.disconnect(); obs = null; }
    for (const [n, orig] of TEXT) if (n.isConnected) n.nodeValue = orig;
    for (const [el, m] of ATTR) if (el.isConnected) for (const [a, v] of Object.entries(m)) el.setAttribute(a, v);
    TEXT.clear(); SHOWN.clear(); ATTR.clear();
  }
}
// Texte d'un élément tel qu'il serait sans masquage (tri des tableaux, copie)
export function plain(el) {
  if (!on) return el.textContent;
  let s = '';
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) s += TEXT.has(n) ? TEXT.get(n) : n.nodeValue;
  return s;
}
// Pour les tests : le masquage d'un texte donné (sans toucher au DOM)
export const _maskString = (s, numeric = false) => (numeric ? maskBare(maskCore(s)) : maskCore(s));
