// Lecture « toutes banques » d'un relevé : CSV, Excel, PDF — module PUR (aucun DOM), utilisable dans le navigateur et dans Node (tests).
// Activé quand le fichier n'est PAS un relevé Revolut (voir statement.js). Principe : on reconnaît les colonnes par leur titre
// (« Date opération », « Libellé », « Débit », « Crédit », « Montant »… en français, anglais, allemand, espagnol), sinon par leur contenu ;
// en dernier recours l'écran demande à l'utilisateur quelle colonne est la date, le libellé et le montant (mapping manuel).
// Résultat identique à revolut.js : { format, lines:[{date, libelle, montant(signé), devise, solde, kind, source, hash}], skipped, warnings, error?, mapping? }
import { parseAmount, parseDate, parseCsvRows, hash64, normLabel, kindFromText, groupLines, extractPdfItems, CURRENCIES } from './revolut.js';

export const SOURCE = 'Banque';

// ---------- titres de colonnes reconnus (normalisés : minuscules, sans accents ni ponctuation) ----------
// L'ordre compte : le 1er de la liste est préféré (date de l'opération avant date de valeur).
const SYN = {
  date: ['date', 'date operation', 'date de l operation', 'date d operation', 'date op', 'dateop', 'date comptable', 'date de comptabilisation', 'date de transaction', 'transaction date', 'booking date', 'posting date', 'buchungstag', 'datum', 'fecha', 'fecha operacion', 'data', 'date valeur', 'date de valeur', 'value date', 'valutadatum', 'dateval'],
  label: ['libelle', 'libelle de l operation', 'libelle operation', 'libelle simplifie', 'description', 'description de l operation', 'details', 'detail', 'detail de l ecriture', 'intitule', 'motif', 'objet', 'beneficiaire', 'contrepartie', 'payee', 'narrative', 'memo', 'label', 'transaction', 'nom', 'counterparty', 'name', 'verwendungszweck', 'buchungstext', 'concepto', 'reference', 'payment reference', 'informations complementaires'],
  amount: ['montant', 'montant eur', 'montant en eur', 'montant de l operation', 'montant total ttc', 'montant ttc', 'amount', 'amount eur', 'transaction amount', 'somme', 'valeur', 'betrag', 'importe', 'montant mad', 'montant dh'],
  debit: ['debit', 'debits', 'debit eur', 'debit euros', 'montant debit', 'sortie', 'sorties', 'retrait', 'retraits', 'depense', 'depenses', 'paid out', 'money out', 'withdrawal', 'withdrawals', 'soll', 'cargo'],
  credit: ['credit', 'credits', 'credit eur', 'credit euros', 'montant credit', 'entree', 'entrees', 'depot', 'depots', 'versement', 'versements', 'recette', 'recettes', 'paid in', 'money in', 'deposit', 'deposits', 'haben', 'abono'],
  sign: ['sens', 'd c', 'dc', 'debit credit', 'credit debit', 'cr dr', 'dr cr', 'type de mouvement', 'sens du mouvement'],
  currency: ['devise', 'currency', 'monnaie', 'cur', 'waehrung'],
  balance: ['solde', 'solde eur', 'balance', 'accountbalance', 'solde apres operation', 'running balance', 'solde comptable', 'saldo'],
  state: ['statut', 'etat', 'status', 'state'],
};
const norm = (h) => normLabel(h);
// score d'un titre pour une liste de synonymes : égalité (priorité à l'ordre de la liste) > mot contenu
function headScore(h, list) {
  const n = norm(h);
  if (!n) return 0;
  const i = list.indexOf(n);
  if (i >= 0) return 1000 - i;
  let best = 0;
  list.forEach((s, k) => { if (s.length >= 4 && new RegExp(`(^| )${s.replace(/ /g, ' ')}( |$)`).test(n)) best = Math.max(best, 500 - k); });
  return best;
}
const isDate = (v) => !!parseDate(v);
const num = (v, hint) => (v === '' || v == null ? null : parseAmount(v, hint));

// ---------- reconnaissance des colonnes ----------
export function guessLayout(rows) {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const row = rows[i];
    if (!row || row.filter((c) => String(c ?? '').trim()).length < 3) continue;
    const used = new Set(), cols = {};
    const pick = (key, { multi = 0 } = {}) => {
      const found = [];
      row.forEach((h, ci) => { if (!used.has(ci)) { const s = headScore(h, SYN[key]); if (s) found.push([s, ci]); } });
      found.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      const take = found.slice(0, Math.max(1, multi || 1)).map((f) => f[1]);
      take.forEach((c) => used.add(c));
      return multi ? take : take[0];
    };
    // les plus spécifiques d'abord, pour qu'un « Montant débit » ne soit pas pris pour le montant
    cols.debit = pick('debit'); cols.credit = pick('credit'); cols.sign = pick('sign'); cols.balance = pick('balance');
    cols.currency = pick('currency'); cols.state = pick('state');
    cols.date = pick('date');
    if (cols.debit == null || cols.credit == null) cols.amount = pick('amount');
    cols.label = pick('label', { multi: 3 }) || [];
    if (!Array.isArray(cols.label)) cols.label = cols.label == null ? [] : [cols.label];
    const hasAmount = cols.amount != null || (cols.debit != null || cols.credit != null);
    if (cols.date != null && hasAmount && (cols.label.length || row.length > 3)) return { index: i, cols, headers: row.map((h) => String(h ?? '').trim()), headerless: false };
  }
  return guessByContent(rows);
}

// Pas de titres exploitables : on regarde le contenu (colonne de dates, colonnes de montants, colonne de texte la plus longue)
function guessByContent(rows) {
  const sample = rows.slice(0, 200).filter((r) => r && r.length >= 3);
  if (sample.length < 2) return null;
  const width = Math.max(...sample.map((r) => r.length));
  const stat = Array.from({ length: width }, (_, c) => {
    let d = 0, a = 0, filled = 0, len = 0;
    for (const r of sample) {
      const v = r[c]; if (v == null || String(v).trim() === '') continue;
      filled++; len += String(v).length;
      if (isDate(v)) d++; else if (num(v) != null && !/[A-Za-z]{3,}/.test(String(v))) a++;
    }
    return { c, d, a, filled, avg: filled ? len / filled : 0, n: sample.length };
  });
  const dateCol = [...stat].sort((x, y) => y.d - x.d)[0];
  if (!dateCol || dateCol.d < Math.max(2, sample.length * 0.6)) return null;
  const numCols = stat.filter((s) => s.c !== dateCol.c && s.a >= Math.max(2, sample.length * 0.3)).sort((x, y) => y.a - x.a);
  const textCol = [...stat].filter((s) => s.c !== dateCol.c && !numCols.some((n) => n.c === s.c) && s.filled >= sample.length * 0.5).sort((x, y) => y.avg - x.avg)[0];
  if (!numCols.length || !textCol) return null;
  const cols = { date: dateCol.c, label: [textCol.c], balance: null, currency: null, sign: null, state: null };
  // deux colonnes de montants qui ne sont jamais remplies ensemble = débit / crédit ; sinon : le montant, puis (la dernière) le solde
  const [n1, n2] = numCols;
  if (n2) {
    let both = 0; for (const r of sample) if (num(r[n1.c]) != null && num(r[n2.c]) != null) both++;
    if (both <= sample.length * 0.1) { cols.debit = Math.min(n1.c, n2.c); cols.credit = Math.max(n1.c, n2.c); }
    else { cols.amount = Math.min(n1.c, n2.c); cols.balance = Math.max(n1.c, n2.c); }
  } else cols.amount = n1.c;
  const first = rows.findIndex((r) => r && isDate(r[cols.date]));
  return { index: first - 1, cols, headers: [], headerless: true };
}

const DEBIT_WORDS = /^(d|db|dr|debit|debiteur|debite|sortie|retrait|-)$/;
const CREDIT_WORDS = /^(c|cr|credit|crediteur|credite|entree|depot|\+)$/;
const OK_STATE = /^(|completed|complete|termine|terminee|effectue|effectuee|done|settled|booked|valide|validee|comptabilise|comptabilisee|execute|executee)$/;

function detectCurrency(headers, fallback) {
  const t = headers.join(' ');
  const m = t.match(/\b(EUR|USD|GBP|CHF|MAD)\b/i);
  if (m) return m[1].toUpperCase();
  if (/€/.test(t)) return 'EUR'; if (/\bDH\b|dirham/i.test(t)) return 'MAD'; if (/\$/.test(t)) return 'USD'; if (/£/.test(t)) return 'GBP';
  return fallback || 'EUR';
}

function finalize(lines) {
  const seen = new Map();
  for (const l of lines) {
    const base = [SOURCE, l.date, l.montant.toFixed(2), l.devise, normLabel(l.libelle)].join('|');
    const rank = (seen.get(base) || 0) + 1; seen.set(base, rank);
    l.hash = hash64(`${base}|${rank}`);
  }
  return lines;
}
const makeLine = (o) => ({ source: SOURCE, solde: null, typeOp: '', kind: 'card', ...o });
const cleanLabel = (t) => String(t || '').replace(/\b[A-Z]{2}\d{2}[A-Z0-9 ]{10,32}\b/g, '').replace(/\s+/g, ' ').trim();

// ---------- CSV / Excel : lignes de cellules → résultat ----------
export function parseGenericRows(rows, { mapping = null, fallbackCurrency = '', decimalHint = '', format = 'csv' } = {}) {
  const res = { format: `${format}-generique`, lines: [], skipped: [], warnings: [] };
  const lay = mapping ? { index: mapping.index ?? 0, cols: { ...mapping, label: [].concat(mapping.label ?? []) }, headers: (rows[mapping.index] || []).map(String), headerless: false } : guessLayout(rows);
  if (!lay) {
    res.error = 'Je n’ai pas reconnu les colonnes de ce fichier (date, libellé, montant).';
    res.mapping = buildMapping(rows);
    return res;
  }
  const { cols } = lay;
  if (lay.headerless) res.warnings.push('Ce fichier n’a pas de titres de colonnes : date, libellé et montants ont été devinés. Vérifie les premières lignes avant de valider.');
  const cur0 = detectCurrency(lay.headers, fallbackCurrency);
  const get = (r, k) => (cols[k] == null || cols[k] === '' ? '' : r[cols[k]]);
  let guessedSign = 0;
  for (const r of rows.slice(lay.index + 1)) {
    if (!r || !r.some((c) => String(c ?? '').trim() !== '')) continue;
    const label = cleanLabel(cols.label.map((c) => String(r[c] ?? '').trim()).filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' — '));
    const dateRaw = get(r, 'date'), date = parseDate(dateRaw);
    let montant = null;
    const sgn = cols.sign != null ? norm(get(r, 'sign')) : '';
    if (cols.debit != null || cols.credit != null) {
      const dv = num(get(r, 'debit'), decimalHint), cv = num(get(r, 'credit'), decimalHint);
      if (cv != null && cv !== 0) montant = Math.abs(cv);
      if (dv != null && dv !== 0) montant = (montant || 0) - Math.abs(dv);
      if (montant == null && ((dv === 0 && cv == null) || (cv === 0 && dv == null) || (dv === 0 && cv === 0))) montant = 0;
    } else {
      const a = num(get(r, 'amount'), decimalHint);
      if (a != null) montant = a;
      if (a != null && sgn) { if (DEBIT_WORDS.test(sgn)) montant = -Math.abs(a); else if (CREDIT_WORDS.test(sgn)) montant = Math.abs(a); }
    }
    if (!date) { if (montant) res.skipped.push({ reason: 'illisible', label: label || '(sans libellé)', date: String(dateRaw ?? ''), montant, devise: cur0 }); continue; }   // ligne de total, de solde, de pied de page : ignorée en silence
    if (montant == null) { res.skipped.push({ reason: 'illisible', label: label || '(sans libellé)', date, montant: '', devise: cur0 }); continue; }
    if (!OK_STATE.test(norm(get(r, 'state')))) { res.skipped.push({ reason: 'annulée, refusée ou en cours', label, date, montant, devise: cur0 }); continue; }
    let devise = String(get(r, 'currency') ?? '').trim().toUpperCase() || cur0;
    if (devise === 'DH') devise = 'MAD';
    if (!CURRENCIES.includes(devise)) { res.skipped.push({ reason: `devise ${devise} non gérée`, label, date, montant, devise }); continue; }
    if (montant === 0) continue;
    const solde = cols.balance != null ? num(get(r, 'balance'), decimalHint) : null;
    res.lines.push(makeLine({ date, libelle: label || '(sans libellé)', montant: Math.round(montant * 100) / 100, devise, solde, kind: kindFromText(label) }));
  }
  if (cols.amount != null && cols.debit == null && !cols.sign && res.lines.length > 5 && res.lines.every((l) => l.montant > 0)) { res.warnings.push('Tous les montants sont positifs : le sens (dépense / revenu) n’a pas pu être lu. Choisis les colonnes « Débit » et « Crédit » si ton fichier en a deux.'); guessedSign = 1; }
  finalize(res.lines);
  if (!res.lines.length && !res.skipped.length) { res.error = 'Aucune opération trouvée dans ce fichier.'; res.mapping = buildMapping(rows); }
  else if (!res.lines.length) { res.error = 'Aucune opération exploitable : vérifie les colonnes choisies.'; res.mapping = buildMapping(rows, lay); }
  res.guessed = { cols, index: lay.index, headerless: lay.headerless, guessedSign };
  return res;
}

// Données pour l'écran « quelle colonne est quoi ? » : ligne de titres supposée, titres, aperçu, choix par défaut
export function buildMapping(rows, lay = null) {
  const width = Math.max(0, ...rows.slice(0, 60).map((r) => (r ? r.length : 0)));
  let idx = lay ? lay.index : rows.findIndex((r) => r && r.filter((c) => String(c ?? '').trim()).length >= Math.max(3, width - 1));
  if (idx < 0) idx = 0;
  const headers = Array.from({ length: width }, (_, c) => String((rows[idx] || [])[c] ?? '').trim() || `Colonne ${c + 1}`);
  const g = lay && lay.cols ? lay.cols : {};
  return { rows, index: idx, headers, preview: rows.slice(idx + 1, idx + 6), guess: { date: g.date ?? null, label: [].concat(g.label ?? []), amount: g.amount ?? null, debit: g.debit ?? null, credit: g.credit ?? null } };
}

// ---------- PDF ----------
const PDF_H = {
  date: ['date', 'date operation', 'date op', 'date de l operation', 'date comptable', 'date valeur', 'datum', 'booking date', 'transaction date'],
  label: ['libelle', 'libelle de l operation', 'operation', 'operations', 'description', 'details', 'detail', 'nature de l operation', 'intitule', 'transaction', 'beneficiaire', 'libelle des operations'],
  debit: ['debit', 'debits', 'debit euros', 'debit eur', 'retrait', 'retraits', 'sorties', 'sortie', 'montant debit', 'paid out', 'money out', 'withdrawals'],
  credit: ['credit', 'credits', 'credit euros', 'credit eur', 'depot', 'depots', 'versement', 'versements', 'entrees', 'entree', 'montant credit', 'paid in', 'money in', 'deposits'],
  amount: ['montant', 'montant eur', 'montant en eur', 'amount', 'betrag'],
  balance: ['solde', 'solde eur', 'balance', 'accountbalance', 'saldo'],
};
const PDF_PHRASES = Object.values(PDF_H).flat().sort((a, b) => b.length - a.length);
const joinI = (items) => items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
// un montant de relevé a presque toujours 2 décimales (écarte années, références, numéros) ; signe devant, derrière ou entre parenthèses
const looksAmt = (s) => /^[-+−(]?\s*[€$£]?\s*\d[\d\s.,']*[.,]\d{2}\s*[€$£)]?\s*[-−]?$/.test(String(s).trim());
const SHORT_DATE = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?$/;
const sub = (it, from, to) => { const n = Math.max(1, it.str.length); return { ...it, str: it.str.slice(from, to), x: it.x + (it.w || 0) * from / n, w: (it.w || 0) * (to - from) / n }; };

// un item pdf.js peut regrouper plusieurs titres (« Débit Crédit ») : on le redécoupe
function splitHeader(it) {
  const low = norm(it.str);
  if (it.str.length !== low.length && !/[éèêàùô]/i.test(it.str)) return [it];
  const flat = it.str.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (flat.length !== it.str.length) return [it];
  const re = new RegExp(`(?<![a-z])(${PDF_PHRASES.map((x) => x.replace(/ /g, '\\s+')).join('|')})(?![a-z])`, 'g');
  const ms = [...flat.matchAll(re)];
  return ms.length >= 2 ? ms.map((m) => sub(it, m.index, m.index + m[0].length)) : [it];
}
// « 1 » + « 234,56 » (milliers séparés par une espace) → « 1 234,56 »
function mergeThousands(items) {
  const out = [];
  for (const it of items) {
    const prev = out[out.length - 1];
    if (prev && /^[-+−(]?\d{1,3}$/.test(prev.str.trim()) && /^\d{3}([.,]\d{2})?\)?$/.test(it.str.trim()) && it.x - (prev.x + (prev.w || 0)) < 8) { out[out.length - 1] = { ...prev, str: `${prev.str.trim()} ${it.str.trim()}`, w: it.x + (it.w || 0) - prev.x }; }
    else out.push(it);
  }
  return out;
}

function headerOf(line) {
  const items = line.items.flatMap(splitHeader);
  const found = {};
  for (const it of items) for (const [k, list] of Object.entries(PDF_H)) { const n = norm(it.str); if (!found[k] && list.includes(n)) found[k] = it; }
  const ok = found.date && (found.label || found.debit || found.credit || found.amount) && ((found.debit && found.credit) || found.amount);
  if (!ok) return null;
  const mk = (it) => (it ? { left: it.x, right: it.x + (it.w || 0), center: it.x + (it.w || 0) / 2 } : null);
  return { date: mk(found.date), label: mk(found.label), debit: mk(found.debit), credit: mk(found.credit), amount: mk(found.amount), balance: mk(found.balance) };
}

const SKIP_LINE = /^(total|ancien solde|nouveau solde|solde (initial|final|precedent|au|de depart|de fin)|report|sous[- ]total|page\s*\d|\d+\s*\/\s*\d+$|iban|bic\b|www\.|siege|rcs|capital|releve (de|des|du) |extrait de compte|relev[eé] d.identite|opening balance|closing balance|balance brought)/i;

export function parsePdfGeneric(items, { fallbackCurrency = '' } = {}) {
  const res = { format: 'pdf-generique', lines: [], skipped: [], warnings: [] };
  const lines = groupLines(items.map((it) => ({ ...it })));
  const fullText = lines.map((l) => joinI(l.items)).join('\n');
  const cur = (fullText.match(/\b(EUR|USD|GBP|CHF|MAD)\b/) || [])[1] || (/€|\beuros?\b/i.test(fullText) ? 'EUR' : /\bDH\b|dirham/i.test(fullText) ? 'MAD' : fallbackCurrency || 'EUR');
  // année : dernière date complète du début de document (période du relevé), pour les dates « 12/10 » sans année
  const full = [...fullText.slice(0, 2500).matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)].map((m) => ({ y: +m[3], m: +m[2] }));
  const end = full.length ? full.reduce((a, b) => (b.y * 12 + b.m > a.y * 12 + a.m ? b : a)) : { y: new Date().getFullYear(), m: 12 };
  const yearFor = (m) => (m > end.m ? end.y - 1 : end.y);
  const dateOf = (s) => {
    const t = String(s).trim(), d = parseDate(t);
    if (d && !SHORT_DATE.test(t)) return d;
    const m = t.match(SHORT_DATE);
    if (m && m[3]) return parseDate(t);
    if (m) { const mo = +m[2], day = +m[1]; if (mo >= 1 && mo <= 12 && day >= 1 && day <= 31) return parseDate(`${day}/${mo}/${yearFor(mo)}`); }
    return d;
  };
  let cols = null, prev = null, guessed = 0, noCols = false;
  const flush = () => { if (prev) { res.lines.push(prev); prev = null; } };
  const nearest = (it, keys) => { const ctr = it.x + (it.w || 0) / 2, r = it.x + (it.w || 0); let best = null, bd = Infinity; for (const k of keys) if (cols[k]) { const d = Math.min(Math.abs(ctr - cols[k].center), Math.abs(r - cols[k].right), Math.abs(it.x - cols[k].left)); if (d < bd) { bd = d; best = k; } } return bd <= 70 ? best : null; };
  for (const l of lines) {
    const h = headerOf(l);
    if (h) { flush(); cols = h; noCols = false; continue; }
    l.items = mergeThousands(l.items.slice().sort((a, b) => a.x - b.x));
    const text = joinI(l.items);
    if (!text) continue;
    if (SKIP_LINE.test(norm(text)) && !SHORT_DATE.test(l.items[0].str.trim())) { flush(); continue; }
    const left = cols && cols.label ? cols.label.left - 2 : cols ? Math.min(...['debit', 'credit', 'amount'].filter((k) => cols[k]).map((k) => cols[k].left)) - 120 : Infinity;
    // date en tête de ligne (date opération, puis éventuellement date de valeur juste après)
    const first = l.items[0], t0 = first ? first.str.trim() : '';
    let date = '', rest = l.items;
    if (first && first.x < left + 2) {
      const m = t0.match(/^(\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?)\s+(.+)$/);   // date collée au libellé dans un même item
      const d1 = m ? dateOf(m[1]) : dateOf(t0);
      if (d1) {
        date = d1;
        rest = m ? [{ ...first, str: m[2], x: first.x + (first.w || 0) * m[1].length / Math.max(1, first.str.length) }, ...l.items.slice(1)] : l.items.slice(1);
        const n0 = rest[0] && rest[0].str.trim();
        if (n0 && dateOf(n0) && !looksAmt(n0) && rest[0].x < left + 82) rest = rest.slice(1);
      }
    }
    // montants
    const nums = {}; const textParts = [];
    const amtItems = rest.filter((i) => looksAmt(i.str) && (!cols || i.x + (i.w || 0) > (cols.label ? cols.label.left + 20 : 0)));
    const lastAmts = !cols ? amtItems.slice(-2) : [];
    for (const it of rest) {
      if (cols && amtItems.includes(it)) { const k = nearest(it, ['debit', 'credit', 'amount', 'balance']); if (k) { nums[k] = (nums[k] ? nums[k] + ' ' : '') + it.str.trim(); continue; } }
      if (!cols && lastAmts.includes(it)) continue;
      textParts.push(it);
    }
    const label = cleanLabel(joinI(textParts));
    if (date) {
      flush();
      let montant = null, solde = null;
      if (cols) {
        const dv = nums.debit != null ? parseAmount(nums.debit.replace(/[A-Za-z€$£]/g, '')) : null, cv = nums.credit != null ? parseAmount(nums.credit.replace(/[A-Za-z€$£]/g, '')) : null;
        if (cv) montant = Math.abs(cv); else if (dv) montant = -Math.abs(dv);
        if (montant == null && nums.amount != null) { const a = parseAmount(nums.amount.replace(/[A-Za-z€$£]/g, '')); if (a != null) { const neg = /^[-−(]/.test(nums.amount.trim()) || /[-−]$/.test(nums.amount.trim()); montant = neg ? -Math.abs(a) : a; if (!neg && a > 0 && !/^\+/.test(nums.amount.trim())) { montant = a; guessed++; } } }
        if (nums.balance != null) solde = parseAmount(nums.balance.replace(/[A-Za-z€$£]/g, ''));
      } else if (lastAmts.length) {
        noCols = true;
        const vals = lastAmts.map((i) => ({ raw: i.str.trim(), v: parseAmount(i.str.replace(/[A-Za-z€$£]/g, '')) }));
        const a = vals.length === 2 ? vals[0] : vals[0];
        if (vals.length === 2) solde = vals[1].v;
        if (a.v != null) { const neg = /^[-−(]/.test(a.raw) || /[-−]$/.test(a.raw); montant = neg ? -Math.abs(a.v) : Math.abs(a.v); if (!neg && !/^\+/.test(a.raw)) guessed++; }
      }
      if (montant == null || montant === 0) { if (label) res.skipped.push({ reason: 'illisible', label, date, montant: '', devise: cur }); continue; }
      if (!CURRENCIES.includes(cur)) { res.skipped.push({ reason: `devise ${cur} non gérée`, label, date, montant, devise: cur }); continue; }
      prev = makeLine({ date, libelle: label, montant: Math.round(montant * 100) / 100, devise: cur, solde, kind: kindFromText(label) });
    } else if (prev && label && !Object.keys(nums).length && !lastAmts.length && !/^(page|www|iban|bic|siege|rcs|capital|suite)/i.test(norm(label))) {
      prev.libelle = `${prev.libelle} ${label}`.replace(/\s+/g, ' ').trim().slice(0, 160);
    }
  }
  flush();
  for (const l of res.lines) l.kind = kindFromText(l.libelle);
  if (noCols) res.warnings.push('Colonnes « Débit / Crédit » non repérées dans ce PDF : le sens de chaque montant est deviné d’après son signe. Vérifie avant de valider.');
  if (guessed && cols && !cols.debit) res.warnings.push('Montants sans signe : le sens est à vérifier (un relevé CSV ou Excel est plus fiable).');
  if (!fullText.match(/\b(EUR|USD|GBP|CHF|MAD)\b|€|\bDH\b/i)) res.warnings.push(`Devise du relevé non indiquée : ${fallbackCurrency || 'EUR'} supposée.`);
  if (!res.lines.length) res.error = 'Je n’ai pas réussi à lire les opérations de ce PDF (mise en page inconnue ou PDF scanné). Exporte plutôt le relevé en CSV ou Excel depuis le site de ta banque : c’est le plus fiable.';
  finalize(res.lines);
  return res;
}

// ---------- point d'entrée : un fichier quelconque ----------
export async function parseAnyFile(buffer, { name = '', XLSX = null, pdfjs = null, fallbackCurrency = '' } = {}) {
  const u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const ext = String(name).toLowerCase().split('.').pop();
  const isPdf = ext === 'pdf' || (u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46);
  const isXls = (u8[0] === 0x50 && u8[1] === 0x4b) || (u8[0] === 0xd0 && u8[1] === 0xcf) || ext === 'xlsx' || ext === 'xls';
  const fail = (format, error) => ({ format, lines: [], skipped: [], warnings: [], error });
  if (isPdf) {
    if (!pdfjs) return fail('pdf', 'Lecteur PDF indisponible. Exporte plutôt le relevé en CSV ou Excel.');
    let items; try { items = await extractPdfItems(pdfjs, u8); } catch (e) { return fail('pdf', `PDF illisible (${e.message || 'erreur'}). Exporte plutôt le relevé en CSV ou Excel.`); }
    if (!items.length) return fail('pdf', 'Ce PDF ne contient pas de texte (image scannée ?). Exporte le relevé en CSV ou Excel depuis le site de ta banque.');
    return parsePdfGeneric(items, { fallbackCurrency });
  }
  if (isXls) {
    if (!XLSX) return fail('xlsx', 'Module Excel indisponible.');
    let wb; try { wb = XLSX.read(u8, { type: 'array', cellDates: true }); } catch (e) { return fail('xlsx', `Fichier Excel illisible (${e.message || 'erreur'}).`); }
    let last = null;
    for (const nm of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, raw: true, defval: '' });
      const r = parseGenericRows(rows, { fallbackCurrency, format: 'xlsx' });
      if (!r.error) return r;
      if (!last || (r.mapping && r.mapping.rows.length > (last.mapping ? last.mapping.rows.length : 0))) last = r;
    }
    return last || fail('xlsx', 'Classeur vide.');
  }
  let text = new TextDecoder('utf-8').decode(u8);
  if (text.includes('�')) { try { text = new TextDecoder('windows-1252').decode(u8); } catch { /* garde l'UTF-8 */ } }
  const rows = parseCsvRows(text);
  return parseGenericRows(rows, { fallbackCurrency, decimalHint: rows.delimiter === ';' || rows.delimiter === '\t' ? ',' : '', format: 'csv' });
}
