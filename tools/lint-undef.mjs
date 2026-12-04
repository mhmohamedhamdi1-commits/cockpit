#!/usr/bin/env node
// Détecte les identifiants non définis (et les imports inutilisés) dans les modules ES de app/js, via l'analyseur Babel fourni avec Playwright.
//   node tools/lint-undef.mjs [fichiers…]   (sans argument : tout app/js)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { babelParse, traverse } = require('../node_modules/playwright/lib/transform/babelBundle.js');
const GLOBALS = new Set('Object Array String Number Boolean Math Date JSON Promise Map Set WeakMap WeakSet Symbol Error TypeError RangeError RegExp parseInt parseFloat isFinite isNaN undefined NaN Infinity console window document navigator location localStorage sessionStorage fetch setTimeout clearTimeout setInterval clearInterval requestAnimationFrame cancelAnimationFrame URL URLSearchParams Blob File FileReader FormData Intl crypto indexedDB atob btoa encodeURIComponent decodeURIComponent encodeURI decodeURI structuredClone queueMicrotask MutationObserver ResizeObserver IntersectionObserver Event CustomEvent AbortController TextEncoder TextDecoder Uint8Array Uint16Array Uint32Array Float64Array ArrayBuffer DataView Element HTMLElement Node CSS Notification Image Audio performance screen matchMedia getComputedStyle history alert confirm prompt open print BigInt Reflect Proxy globalThis self caches Response Request Headers WebSocket XMLHttpRequest PublicKeyCredential escape unescape arguments Deno BroadcastChannel DOMParser XMLSerializer SVGElement NodeFilter KeyboardEvent MouseEvent PointerEvent TouchEvent InputEvent Storage Navigator DocumentFragment Text Option Range Selection ClipboardItem EventTarget SubtleCrypto Worker SharedWorker MessageChannel Atomics WebAssembly Date Function'.split(' '));
const files = process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync('app/js', { recursive: true }).filter((f) => f.endsWith('.js') && !/i18n-data|reco-immo-data|impot-data/.test(f)).map((f) => path.join('app/js', f));
let problems = 0;
for (const f of files) {
  let ast;
  try { ast = babelParse(fs.readFileSync(f, 'utf8'), f, false); } catch (e) { console.log(`${f}: ERREUR de syntaxe ${e.message}`); problems++; continue; }
  const undef = new Set(), unused = [];
  traverse(ast, {
    ReferencedIdentifier(p) { const n = p.node.name; if (!p.scope.hasBinding(n) && !GLOBALS.has(n)) undef.add(n); },
    ImportDeclaration(p) { for (const s of p.node.specifiers) { const b = p.scope.getBinding(s.local.name); if (b && !b.referenced) unused.push(s.local.name); } },
  });
  if (undef.size || unused.length) { problems++; console.log(`${f}${undef.size ? '  ✖ non défini : ' + [...undef].join(', ') : ''}${unused.length ? '  ⚠ import inutilisé : ' + unused.join(', ') : ''}`); }
}
console.log(problems ? `${problems} fichier(s) à revoir` : 'Aucun identifiant non défini ✓');
process.exit(0);
