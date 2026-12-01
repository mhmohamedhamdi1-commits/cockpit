// Dessine la facture d'un locataire en image PNG (prête à être envoyée par WhatsApp). Aucune bibliothèque : simple canvas.
import { fmtAmount } from './facture.js';
import { monthLong } from './util.js';

const FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const W = 1080, PAD = 64, SCALE = 2;
const INK = '#111111', MUTED = '#6b6b70', LINE = '#e3e3e8', SOFT = '#f4f4f7';

const frDate = (s) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function rrect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
// Réduit la taille de police jusqu'à ce que le texte tienne dans `max` pixels
function fit(c, text, weight, size, max) {
  let s = size; c.font = `${weight} ${s}px ${FONT}`;
  while (s > 22 && c.measureText(text).width > max) { s -= 2; c.font = `${weight} ${s}px ${FONT}`; }
  return s;
}

export async function renderInvoice(inv) {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const ROW = 88, rows = inv.rows;
  // hauteur = somme exacte des blocs dessinés plus bas (en-tête, locataire, titre du tableau, lignes de 90, total + espace, échéance, pied de page)
  const H = PAD + 150 + 190 + 74 + rows.length * (ROW + 2) + 10 + (124 + 40) + 56 + 50 + PAD;
  const cv = document.createElement('canvas'); cv.width = W * SCALE; cv.height = H * SCALE;
  const c = cv.getContext('2d'); c.scale(SCALE, SCALE);
  c.textBaseline = 'alphabetic';

  c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
  let y = PAD;

  // ---- en-tête : mot « FACTURE » + mois
  c.fillStyle = MUTED; c.font = `700 24px ${FONT}`; c.textAlign = 'left';
  if ('letterSpacing' in c) c.letterSpacing = '4px';
  c.fillText('FACTURE DE LOYER', PAD, y + 24);
  if ('letterSpacing' in c) c.letterSpacing = '0px';
  c.fillStyle = INK; c.font = `800 72px ${FONT}`;
  c.fillText(cap(monthLong(inv.month)), PAD, y + 112);
  y += 150;

  // ---- locataire
  rrect(c, PAD, y, W - 2 * PAD, 150, 28); c.fillStyle = SOFT; c.fill();
  c.fillStyle = MUTED; c.font = `600 24px ${FONT}`; c.fillText('Locataire', PAD + 36, y + 48);
  const nameSize = fit(c, inv.tenant, 800, 52, W - 2 * PAD - 72);
  c.fillStyle = INK; c.font = `800 ${nameSize}px ${FONT}`; c.fillText(inv.tenant, PAD + 36, y + 108);
  const sub = [inv.lot, inv.projet].filter(Boolean).join(' · ');
  if (sub) { c.fillStyle = MUTED; c.font = `500 24px ${FONT}`; c.textAlign = 'right'; c.fillText(sub, W - PAD - 36, y + 48); c.textAlign = 'left'; }
  y += 190;

  // ---- tableau
  c.fillStyle = MUTED; c.font = `700 22px ${FONT}`;
  c.fillText('DÉSIGNATION', PAD + 12, y + 30); c.textAlign = 'right'; c.fillText('MONTANT (MAD)', W - PAD - 12, y + 30); c.textAlign = 'left';
  y += 44;
  c.fillStyle = INK; c.fillRect(PAD, y, W - 2 * PAD, 3); y += 30;
  for (const r of rows) {
    c.fillStyle = INK; c.font = `600 34px ${FONT}`; c.fillText(r.label, PAD + 12, y + 40);
    c.textAlign = 'right'; c.font = `700 34px ${FONT}`; c.fillStyle = r.amount ? INK : '#b4b4ba';
    c.fillText(r.amount ? fmtAmount(r.amount) : '—', W - PAD - 12, y + 40); c.textAlign = 'left';
    y += ROW - 30;
    c.fillStyle = LINE; c.fillRect(PAD, y, W - 2 * PAD, 2); y += 30;
  }
  y += 10;

  // ---- total
  rrect(c, PAD, y, W - 2 * PAD, 124, 28); c.fillStyle = INK; c.fill();
  c.fillStyle = '#ffffff'; c.font = `700 38px ${FONT}`; c.fillText('Total à payer', PAD + 40, y + 76);
  c.textAlign = 'right'; c.font = `800 56px ${FONT}`; c.fillText(`${fmtAmount(inv.total)} MAD`, W - PAD - 40, y + 82); c.textAlign = 'left';
  y += 124 + 40;

  // ---- échéance
  c.fillStyle = MUTED; c.font = `600 26px ${FONT}`; c.fillText('Échéance de paiement', PAD + 12, y + 30);
  c.fillStyle = INK; c.textAlign = 'right'; c.font = `800 34px ${FONT}`; c.fillText(frDate(inv.due), W - PAD - 12, y + 32); c.textAlign = 'left';
  y += 56;
  c.fillStyle = LINE; c.fillRect(PAD, y, W - 2 * PAD, 2);
  c.fillStyle = MUTED; c.font = `500 24px ${FONT}`; c.textAlign = 'center'; c.fillText('Merci de régler avant la date d’échéance.', W / 2, y + 50); c.textAlign = 'left';

  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('Image impossible à générer'))), 'image/png'));
}

export const invoiceFileName = (inv) => `Facture ${inv.month} - ${inv.tenant}`.replace(/[\\/:*?"<>|]+/g, '').trim() + '.png';
