// Écrivain PDF minimal (sans dépendance) : une image JPEG pleine page par page, format A4.
// Les documents sont dessinés sur canvas (le navigateur gère l'arabe : formes des lettres, sens de lecture),
// puis assemblés ici en un vrai fichier PDF partageable.
const enc = new TextEncoder();

/** pages : [{ jpeg: Uint8Array, w: largeur px, h: hauteur px }] → Uint8Array (application/pdf). */
export function makePdf(pages, { title = 'Document' } = {}) {
  const W = 595.28, H = 841.89;   // A4 en points
  const parts = []; const offsets = []; let len = 0;
  const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); for (const b of [].concat(body)) push(b); push('\nendobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = pages.length, kids = [];
  // 1 catalogue, 2 pages, 3 infos, puis par page : page, image, contenu
  for (let i = 0; i < n; i++) kids.push(`${4 + i * 3} 0 R`);
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${n} >>`);
  obj(3, `<< /Title (${String(title).replace(/[()\\]/g, '').replace(/[^\x20-\x7e]/g, '')}) /Producer (Finance Immo) >>`);
  pages.forEach((p, i) => {
    const pg = 4 + i * 3, im = pg + 1, ct = pg + 2;
    obj(pg, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im${i} ${im} 0 R >> >> /Contents ${ct} 0 R >>`);
    obj(im, [`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`, p.jpeg, '\nendstream']);
    const content = `q ${W} 0 0 ${H} 0 0 cm /Im${i} Do Q`;
    obj(ct, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });
  const total = 4 + n * 3;
  const xref = len;
  push(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let k = 1; k < total; k++) push(`${String(offsets[k]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(len); let o = 0; for (const b of parts) { out.set(b, o); o += b.length; }
  return out;
}
