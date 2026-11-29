// Génère les icônes des applications Finance (porte-monnaie) et Finance Pro (mallette) : carré noir arrondi, symbole blanc.
// node tools/make-icons.mjs   (rendu par Chromium : SVG → PNG 180 / 192 / 512 et version « maskable »)
import fs from 'node:fs';
import path from 'node:path';
import { launch } from '../tests/browser.mjs';

const OUT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../app/icons');
const GLYPH = {
  perso: 'M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4M21 12v4h-4a2 2 0 0 1 0-4z',
  immo: 'M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18zM6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2M10 6h4M10 10h4M10 14h4M10 18h4',
  pro: 'M2 9a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2M2 13h20',
};
// rx : coins (0 pour les versions plein cadre : iOS et « maskable » arrondissent eux-mêmes) ; pad : marge autour du symbole
const svg = (d, { rx = 112, pad = 112 } = {}) => {
  const s = (512 - 2 * pad) / 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${rx}" fill="#000"/><g transform="translate(${pad} ${pad}) scale(${s})" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></g></svg>`;
};
const b = await launch();
const page = await b.newPage();
for (const [ed, d] of Object.entries(GLYPH)) {
  fs.writeFileSync(path.join(OUT, `${ed}-noir.svg`), svg(d));
  const shots = [['192', 192, { rx: 112 }], ['512', 512, { rx: 112 }], ['apple-touch', 180, { rx: 0, pad: 104 }], ['maskable-512', 512, { rx: 0, pad: 140 }]];
  for (const [name, size, o] of shots) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg(d, o).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await page.screenshot({ path: path.join(OUT, `${ed}-${name}-noir.png`), omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  }
  console.log('icônes', ed);
}
await b.close();
