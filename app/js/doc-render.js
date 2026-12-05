// Rendu des documents locatifs bilingues (français + arabe) sur canvas A4, puis export PDF (pdf-lite.js).
// Le contenu vient de documents.payload (copie figée) : un même document se régénère toujours à l'identique.
import { makePdf } from './pdf-lite.js';

const W = 1240, H = 1754, M = 80;   // A4 à 150 ppp
const FONT = 'system-ui, -apple-system, "Segoe UI", "Geeza Pro", "Noto Naskh Arabic", Tahoma, Arial, sans-serif';
const fmt = (v) => `${Number(v || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MAD`;

function wrap(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const w of para.split(' ')) { const t = line ? line + ' ' + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line);
  }
  return out;
}
function text(ctx, s, x, y, { size = 24, bold = false, color = '#111', rtl = false, align, maxW = 0 } = {}) {
  ctx.font = `${bold ? '700 ' : ''}${size}px ${FONT}`; ctx.fillStyle = color; ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = align || (rtl ? 'right' : 'left');
  ctx.fillText(s, x, y, maxW || undefined);
}
function para(ctx, s, x, y, maxW, { size = 22, rtl = false, color = '#222', lh = 1.45 } = {}) {
  ctx.font = `${size}px ${FONT}`; ctx.direction = rtl ? 'rtl' : 'ltr'; ctx.textAlign = rtl ? 'right' : 'left'; ctx.fillStyle = color;
  const lines = wrap(ctx, s, maxW); lines.forEach((l, i) => ctx.fillText(l, x, y + i * size * lh)); return y + lines.length * size * lh;
}

/** Dessine un document (payload) sur un canvas et le renvoie. */
export function drawDocument(p, canvas = document.createElement('canvas')) {
  canvas.width = W; canvas.height = H;
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  // bandeau
  c.fillStyle = '#0b0b0b'; c.fillRect(0, 0, W, 150);
  text(c, p.titreFr || '', M, 72, { size: 40, bold: true, color: '#fff' });
  text(c, p.titreAr || '', W - M, 72, { size: 40, bold: true, color: '#fff', rtl: true });
  text(c, `N° ${p.numero || '—'}`, M, 120, { size: 22, color: '#ccc' });
  text(c, `${p.dateLabel || ''}`, W - M, 120, { size: 22, color: '#ccc', align: 'right' });
  // parties
  let y = 200;
  const box = (x, w, labFr, labAr, lines) => {
    c.strokeStyle = '#d9d8d2'; c.lineWidth = 2; c.strokeRect(x, y, w, 170);
    text(c, labFr, x + 18, y + 36, { size: 20, bold: true, color: '#666' }); text(c, labAr, x + w - 18, y + 36, { size: 20, bold: true, color: '#666', rtl: true });
    lines.filter(Boolean).slice(0, 4).forEach((l, i) => text(c, l, x + 18, y + 74 + i * 30, { size: 22, color: '#111' }));
  };
  const half = (W - 2 * M - 30) / 2;
  box(M, half, 'Bailleur', 'المكري', [p.bailleur?.nom, p.bailleur?.adresse, p.bailleur?.tel, p.bailleur?.email]);
  box(M + half + 30, half, 'Locataire', 'المكتري', [p.locataire?.nom, p.locataire?.contact, p.locataire?.email]);
  y += 210;
  // bien et période
  text(c, 'Bien loué', M, y, { size: 20, bold: true, color: '#666' }); text(c, 'المحل المكترى', W - M, y, { size: 20, bold: true, color: '#666', rtl: true });
  text(c, [p.bien?.projet, p.bien?.lot].filter(Boolean).join(' — '), M, y + 34, { size: 24 });
  y += 80;
  if (p.periodeLabel) {
    text(c, 'Période', M, y, { size: 20, bold: true, color: '#666' }); text(c, 'الفترة', W - M, y, { size: 20, bold: true, color: '#666', rtl: true });
    text(c, p.periodeLabel, M, y + 34, { size: 24 }); if (p.periodeAr) text(c, p.periodeAr, W - M, y + 34, { size: 24, rtl: true });
    y += 80;
  }
  // tableau des montants
  if (p.lignes?.length) {
    c.fillStyle = '#f2f1ed'; c.fillRect(M, y, W - 2 * M, 50);
    text(c, 'Désignation  البيان', M + 18, y + 33, { size: 20, bold: true }); text(c, 'Montant  المبلغ', W - M - 18, y + 33, { size: 20, bold: true, align: 'right' });
    y += 50;
    for (const l of p.lignes) {   // désignation française, puis arabe dessous (aucun chevauchement), montant à droite
      const rh = l.ar ? 78 : 50;
      c.strokeStyle = '#ecebe6'; c.beginPath(); c.moveTo(M, y + rh); c.lineTo(W - M, y + rh); c.stroke();
      text(c, l.fr, M + 18, y + 34, { size: 22, maxW: W - 2 * M - 320 }); if (l.ar) text(c, l.ar, W - M - 300, y + 64, { size: 20, rtl: true, color: '#444' });
      text(c, fmt(l.montant), W - M - 18, y + 34, { size: 22, align: 'right' });
      y += rh;
    }
    const tot = (fr, ar, v, bold) => { text(c, `${fr}  ${ar}`, W - M - 300, y + 36, { size: 22, bold, align: 'right' }); text(c, fmt(v), W - M - 18, y + 36, { size: 22, bold, align: 'right' }); y += 46; };
    y += 10;
    tot('Total', 'المجموع', p.total, true);
    if (p.paye != null && p.kind !== 'avis' && p.kind !== 'facture') tot('Payé', 'المؤدى', p.paye, false);
    if (p.reste > 0 && p.kind !== 'quittance') tot('Reste à payer', 'الباقي', p.reste, true);
    y += 20;
  }
  // texte bilingue
  const colW = (W - 2 * M - 40) / 2;
  const yFr = para(c, p.texteFr || '', M, y + 20, colW, { size: 22 });
  const yAr = para(c, p.texteAr || '', W - M, y + 20, colW, { size: 22, rtl: true });
  y = Math.max(yFr, yAr) + 40;
  if (p.dueDateLabel) { text(c, `Date d'échéance : ${p.dueDateLabel}`, M, y, { size: 22, bold: true }); text(c, `تاريخ الاستحقاق : ${p.dueDateLabel}`, W - M, y, { size: 22, bold: true, rtl: true }); y += 50; }
  // pied
  const fy = H - 220;
  text(c, `Fait à ${p.bailleur?.ville || '—'}, le ${p.dateLabel || ''}`, M, fy, { size: 22 });
  const dnum = p.date ? p.date.split('-').reverse().join('/') : '';
  text(c, `حرر في ${p.bailleur?.ville || ''} بتاريخ ${dnum}`, W - M, fy, { size: 22, rtl: true });
  text(c, 'Signature du bailleur', M, fy + 50, { size: 20, color: '#666' }); text(c, 'توقيع المكري', W - M, fy + 50, { size: 20, color: '#666', rtl: true });
  if (p.bailleur?.signature) text(c, p.bailleur.signature, M, fy + 110, { size: 34, color: '#1c5cab' });
  text(c, p.mention || 'Document généré par Finance Immo', W / 2, H - 40, { size: 16, color: '#999', align: 'center' });
  return canvas;
}

const toJpeg = (canvas) => new Promise((res, rej) => canvas.toBlob((b) => (b ? b.arrayBuffer().then((x) => res(new Uint8Array(x))) : rej(new Error('Rendu impossible'))), 'image/jpeg', 0.9));

/** Un ou plusieurs documents → fichier PDF (File) prêt à partager. */
export async function documentsPdf(payloads, filename) {
  const pages = [];
  for (const p of payloads) { const cv = drawDocument(p); pages.push({ jpeg: await toJpeg(cv), w: W, h: H }); }
  const bytes = makePdf(pages, { title: filename });
  return new File([bytes], filename.endsWith('.pdf') ? filename : filename + '.pdf', { type: 'application/pdf' });
}
