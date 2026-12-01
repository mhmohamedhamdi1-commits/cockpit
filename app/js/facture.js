// Facture mensuelle d'un locataire (logique pure, sans interface) : loyer + eau + électricité + ménage + minuterie.
// Valeurs par défaut : ménage 25 MAD, minuterie 5 MAD ; le loyer vient de la fiche du locataire ; eau et électricité sont saisies chaque mois.
// Mémoire des saisies : une ligne lisible est ajoutée dans la note du locataire (« Facture 12/2026 : loyer 3000, eau 40, … »).
// Elle est synchronisée comme le reste de la fiche (aucune table à ajouter) et sert de « rappel de l'ancienne saisie ».

export const DEFAULTS = { menage: 25, minuterie: 5 };
export const LINES = [['loyer', 'Montant loyer'], ['eau', 'Charges eau'], ['elec', 'Charges électricité'], ['menage', 'Ménage'], ['minuterie', 'Minuterie']];

const num = (v) => { const x = parseFloat(String(v ?? '').replace(',', '.').replace(/\s/g, '')); return Number.isFinite(x) && x > 0 ? Math.round(x * 100) / 100 : 0; };
export const clean = (f) => ({ loyer: num(f.loyer), eau: num(f.eau), elec: num(f.elec), menage: num(f.menage), minuterie: num(f.minuterie) });
export const invoiceTotal = (f) => { const c = clean(f); return Math.round((c.loyer + c.eau + c.elec + c.menage + c.minuterie) * 100) / 100; };

// 1 234,5 → « 1 234,50 » seulement s'il y a des centimes ; espaces ordinaires (les espaces insécables s'affichent mal dans une image)
export function fmtAmount(v) {
  const x = Math.round((+v || 0) * 100) / 100;
  const [i, d] = x.toFixed(2).split('.');
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (d === '00' ? '' : ',' + d);
}

// Échéance par défaut : le `day` du mois facturé (5 par défaut, comme les messages de rappel), borné au dernier jour du mois
export function dueDate(month, day = 5) {
  const [y, m] = month.split('-').map(Number), last = new Date(y, m, 0).getDate();
  return `${month}-${String(Math.min(Math.max(1, Math.round(day) || 5), last)).padStart(2, '0')}`;
}

// ---------- mémoire dans la note du locataire ----------
const LINE_RE = /^Facture (\d{2})\/(\d{4}) : (.*)$/;
const KEYS = { loyer: 'loyer', eau: 'eau', 'électricité': 'elec', 'ménage': 'menage', minuterie: 'minuterie' };
const LABELS = { loyer: 'loyer', eau: 'eau', elec: 'électricité', menage: 'ménage', minuterie: 'minuterie' };

export function historyLine(month, f) {
  const c = clean(f);
  return `Facture ${month.slice(5, 7)}/${month.slice(0, 4)} : ${Object.keys(LABELS).map((k) => `${LABELS[k]} ${fmtAmount(c[k])}`).join(', ')} = ${fmtAmount(invoiceTotal(c))} MAD`;
}
// Toutes les factures déjà notées : { 'AAAA-MM': { loyer, eau, elec, menage, minuterie } }
export function parseHistory(note = '') {
  const out = {};
  for (const raw of String(note || '').split('\n')) {
    const m = LINE_RE.exec(raw.trim()); if (!m) continue;
    const f = { loyer: 0, eau: 0, elec: 0, menage: 0, minuterie: 0 };
    for (const part of m[3].replace(/\s=\s.*$/, '').split(', ')) {
      const p = /^(\S+) ([\d ]+(?:,\d+)?)$/.exec(part.trim());
      if (p && KEYS[p[1]]) f[KEYS[p[1]]] = num(p[2].replace(/ /g, ''));
    }
    out[`${m[2]}-${m[1]}`] = f;
  }
  return out;
}
// Dernière facture notée AVANT le mois demandé (le rappel affiché sous eau / électricité)
export function previousOf(note, month) {
  const h = parseHistory(note), k = Object.keys(h).filter((x) => x < month).sort().pop();
  return k ? { month: k, ...h[k] } : null;
}
// Ajoute (ou remplace, si le mois existe déjà) la ligne du mois dans la note, en tête
export function withHistory(note, month, f) {
  const tag = `Facture ${month.slice(5, 7)}/${month.slice(0, 4)} : `;
  const rest = String(note || '').split('\n').filter((l) => !l.trim().startsWith(tag));
  return [historyLine(month, f), ...rest].join('\n').trim();
}

// Valeurs proposées à l'ouverture du formulaire : loyer connu, ménage / minuterie par défaut, eau et électricité à saisir
// (si ce mois a déjà été validé, on reprend ses valeurs pour pouvoir les corriger)
export function initialValues(tenant, month) {
  const same = parseHistory(tenant.note)[month];
  if (same) return { ...same };
  return { loyer: num(tenant.loyer), eau: 0, elec: 0, menage: DEFAULTS.menage, minuterie: DEFAULTS.minuterie };
}

// Contenu complet de la facture : lignes + total + infos d'en-tête (utilisé par l'image)
export function buildInvoice({ tenant, month, values, due, projet = '', lot = '' }) {
  const c = clean(values);
  return { tenant: tenant.nom, projet, lot, month, due, rows: LINES.map(([k, label]) => ({ key: k, label, amount: c[k] })), total: invoiceTotal(c) };
}
