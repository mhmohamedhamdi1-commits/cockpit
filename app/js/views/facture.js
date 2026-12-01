// Facture mensuelle d'un locataire : formulaire (loyer connu, ménage 25 et minuterie 5 par défaut, eau et électricité saisies,
// rappel du mois précédent) → « Valider » → image du tableau prête à partir sur WhatsApp.
import { h, icon, clear, append, monthLong } from '../util.js';
import { S, ops, upsert, todayMonth, isMine, projetOfLot } from '../state.js';
import { modal, field, toast } from '../ui.js';
import { initialValues, previousOf, withHistory, invoiceTotal, dueDate, buildInvoice, fmtAmount } from '../facture.js';
import { renderInvoice, invoiceFileName } from '../facture-img.js';

const shortLot = (l) => String(l || '').replace(/^\d+\.\s*/, '');
const touch = () => !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);

export function openFacture(tenant, { phone = '' } = {}) {
  const st = { month: todayMonth() };
  const inp = (step = 1) => h('input', { type: 'number', inputmode: 'decimal', min: 0, step });
  const f = { loyer: inp(50), eau: inp(1), elec: inp(1), menage: inp(1), minuterie: inp(1) };
  const month = h('input', { type: 'month', value: st.month });
  const due = h('input', { type: 'date' });
  const total = h('b', { class: 'num', style: { fontSize: '22px' } });
  const err = h('div', { class: 'err' });

  const values = () => Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
  const setValues = (v) => { for (const k of Object.keys(f)) f[k].value = v[k] ? String(v[k]) : ''; };
  const recalc = () => { total.textContent = `${fmtAmount(invoiceTotal(values()))} MAD`; };
  for (const el of Object.values(f)) el.addEventListener('input', recalc);

  // rappel de l'ancienne saisie, sous eau et électricité
  const hint = (key) => {
    const box = h('span');
    return { box, show: () => {
      clear(box);
      const prev = previousOf(fresh().note, st.month);
      if (!prev) { box.textContent = 'Aucune saisie précédente.'; return; }
      const v = prev[key];
      append(box, [`${monthLong(prev.month)} : `, h('b', null, `${fmtAmount(v)} MAD`), ' ', h('button', { type: 'button', class: 'btn sm ghost', onClick: () => { f[key].value = v ? String(v) : ''; recalc(); f[key].focus(); } }, 'Reprendre')]);
    } };
  };
  const hEau = hint('eau'), hElec = hint('elec');
  const fresh = () => S.data.tenants.find((x) => x.id === tenant.id) || tenant;   // la fiche à jour (la note change à chaque validation)
  const load = () => {
    setValues(initialValues(fresh(), st.month));
    due.value = dueDate(st.month, S.P.notifNum('loyer_jour', 5));
    hEau.show(); hElec.show(); recalc();
  };
  month.addEventListener('change', () => { if (/^\d{4}-\d{2}$/.test(month.value)) { st.month = month.value; load(); } });
  load();

  const m = modal({ title: `Facture — ${tenant.nom}`, sub: `${shortLot(tenant.lot)} · ${monthLong(st.month)}`, width: 560, body: [], footer: [] });
  const validate = async () => {
    const v = values();
    if (!(+String(v.loyer).replace(',', '.') > 0)) { err.textContent = 'Le loyer doit être supérieur à 0.'; return; }
    if (!due.value) { err.textContent = 'Indique l’échéance de paiement.'; return; }
    err.textContent = '';
    const projet = (S.data.projets.find((p) => p.id === (tenant.projetId || projetOfLot(tenant.lot))) || {}).nom || '';
    const inv = buildInvoice({ tenant: tenant, month: st.month, values: v, due: due.value, projet, lot: shortLot(tenant.lot) });
    let blob;
    try { blob = await renderInvoice(inv); } catch (e) { err.textContent = 'Impossible de générer l’image : ' + e.message; return; }
    // on garde les montants dans la fiche : ils serviront de rappel le mois prochain
    const cur = fresh();
    if (isMine(cur)) await ops([upsert('tenant', { ...cur, note: withHistory(cur.note, st.month, v) })]);
    preview(inv, blob);
  };
  for (const el of [...Object.values(f), due]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); validate(); } });

  const setTitle = (t) => { const e = m.el.querySelector('header h2'); if (e) e.textContent = t; };
  const form = () => {
    setTitle(`Facture — ${tenant.nom}`);
    clear(m.bodyEl); clear(m.footEl);
    append(m.bodyEl, [
      h('div', { class: 'grid2' }, field('Mois facturé', month), field('Échéance de paiement', due)),
      field('Montant loyer (MAD)', f.loyer, 'Repris de la fiche du locataire'),
      h('div', { class: 'grid2' }, field('Charges eau (MAD)', f.eau, hEau.box), field('Charges électricité (MAD)', f.elec, hElec.box)),
      h('div', { class: 'grid2' }, field('Ménage (MAD)', f.menage, 'Par défaut 25'), field('Minuterie (MAD)', f.minuterie, 'Par défaut 5')),
      h('div', { class: 'split', style: { justifyContent: 'space-between', padding: '10px 14px', background: 'var(--surface)', borderRadius: '12px' } }, h('span', { class: 'lbl' }, 'Total'), total), err]);
    append(m.footEl, [h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), h('button', { class: 'btn primary lg', 'data-act': 'valider', onClick: validate }, 'Valider')]);
    setTimeout(() => f.eau.focus(), 30);
  };

  function preview(inv, blob) {
    const url = URL.createObjectURL(blob), name = invoiceFileName(inv);
    setTitle(`Facture prête — ${tenant.nom}`);
    clear(m.bodyEl); clear(m.footEl);
    append(m.bodyEl, [h('img', { src: url, alt: `Facture ${monthLong(inv.month)} de ${inv.tenant}`, 'data-facture': 'img', style: { width: '100%', borderRadius: '14px', border: '1px solid var(--line, #e3e3e8)' } }),
      h('div', { class: 'note' }, touch() ? 'Appuie sur « WhatsApp » : choisis WhatsApp puis le locataire, l’image est jointe.' : 'Sur ordinateur : « WhatsApp » copie l’image et ouvre la conversation, colle-la avec Ctrl+V.')]);
    const download = () => { const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove(); };
    const whatsapp = async () => {
      const file = new File([blob], name, { type: 'image/png' });
      if (touch() && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: `Facture ${monthLong(inv.month)}` }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
      }
      let copied = false;
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); copied = true; } catch { /* pas de presse-papiers : téléchargement */ }
      if (!copied) download();
      const num = String(phone || '').replace(/[^\d]/g, '');
      if (num.length >= 8) window.open(`https://wa.me/${num}`, '_blank');
      toast(copied ? 'Image copiée : colle-la dans la conversation WhatsApp (Ctrl+V).' : 'Image téléchargée : joins-la dans WhatsApp.');
    };
    append(m.footEl, [h('button', { class: 'btn', onClick: form }, icon('edit', 15), 'Modifier'), h('span', { class: 'sp' }), h('button', { class: 'btn', 'data-act': 'telecharger', onClick: download }, icon('download', 15), 'Télécharger'),
      h('button', { class: 'btn primary lg', 'data-act': 'whatsapp', onClick: whatsapp }, icon('message', 16), 'WhatsApp')]);
  }
  form();
  return m;
}
