import { h, icon, eur, clear, pct, CURRENCIES } from '../util.js';
import { notifVisible, isPerso, isImmo } from '../edition.js';
import { S, ops, upsert, del, setParam, action, savePrefs, flush, emit, isSimple } from '../state.js';
import { modal, field, select, confirmBox, segmented, toast, empty } from '../ui.js';
import { appearanceBlock } from '../theme.js';
import { rolesFor, roleLabel, ROLE_BY_ID } from '../roles.js';
import { sb, isIOS, isStandalone } from '../supa.js';
import { listFactors, addFactor, verifyFactor, removeFactor, changePassword, logout } from '../auth.js';
import { exportExcel, importExcel, listRestorePoints, createRestorePoint, backToPoint, openHistory, backupsEnabled, listBackups, downloadBackup, restoreBackup } from '../data.js';
import { pushStatus, enablePush, disablePush, listDevices, removeDevice, testPush } from '../push.js';
import { CONFIG } from '../../config.js';
import { openLot } from './immo.js';
import { LANGS, setLang } from '../i18n.js';
import { isMine } from '../state.js';
import { securityCard } from './security-settings.js';

export function advLabel() { return 'les réglages avancés (données, actualités, paramètres, catégories)'; }
export function meta() { return { title: 'Paramètres', sub: 'Compte, notifications, données, taux et catégories', period: false, immoToggle: false }; }

function paramInput(label, key, { pctMode = false, step = 'any', hint, type = 'number' } = {}) {
  const raw = S.data.params.find((p) => p.cle === key);
  let v = raw ? raw.valeur : '';
  if (pctMode && v !== '') v = String(Math.round(parseFloat(String(v).replace(',', '.')) * 10000) / 100);
  const el = h('input', { type, step, value: v });
  el.addEventListener('change', async () => {
    let val = el.value;
    if (pctMode) val = String(parseFloat(String(val).replace(',', '.')) / 100);
    await ops([setParam(key, val)], 'Paramètre enregistré');
  });
  return field(label, el, hint);
}

function openCategory(c = {}) {
  const editing = !!c.categorie;
  const act = select(['Perso', 'Immobilier'], c.activite || 'Perso', editing ? { disabled: true } : {});
  const sens = select(['Dépense', 'Revenu'], c.sens || 'Dépense', editing ? { disabled: true } : {});
  const nom = h('input', { type: 'text', value: c.categorie || '' });
  const grp = h('input', { type: 'text', value: c.groupe || '', list: 'grp-list', placeholder: 'ex. Logement, Charges…' });
  const dl = h('datalist', { id: 'grp-list' }, [...new Set(S.data.categories.map((x) => x.groupe))].map((g) => h('option', { value: g })));
  const nat = select([{ value: 'Courant', label: 'Courant — compte dans le résultat' }, { value: 'Investissement', label: 'Investissement — hors résultat' }, { value: 'Financement', label: 'Financement — hors résultat' }], c.nature || 'Courant');
  const ic = h('input', { type: 'text', value: c.icone || '', maxlength: 4, placeholder: '🛒', style: { maxWidth: '90px' } });
  const used = editing ? S.data.tx.filter((t) => (c.code ? t.categorieCode === c.code : t.activite === c.activite && t.sens === c.sens && t.categorie === c.categorie)).length : 0;
  // rôle : à quoi sert la catégorie dans les calculs (les libellés peuvent changer sans effet sur eux)
  const roleSel = h('select');
  const fillRoles = () => {
    clear(roleSel);
    const list = rolesFor(act.value, sens.value);
    roleSel.append(h('option', { value: '' }, 'Aucun (catégorie ordinaire)'), ...list.map((r) => h('option', { value: r.id, selected: r.id === c.role }, r.label)));
    roleSel.value = list.some((r) => r.id === c.role) ? c.role : '';
  };
  const roleHelp = h('div', { class: 'note' });
  const showHelp = () => { const r = ROLE_BY_ID[roleSel.value]; const other = r && S.data.categories.find((x) => x.role === r.id && x.activite === act.value && x.code !== c.code && !x.deleted_at); roleHelp.textContent = r ? `${r.help}.${other ? ` Déjà utilisé par « ${other.categorie} » : les deux comptent.` : ''}` : 'Sans rôle, la catégorie compte comme une opération ordinaire.'; };
  act.addEventListener('change', () => { fillRoles(); showHelp(); }); sens.addEventListener('change', () => { fillRoles(); showHelp(); }); roleSel.addEventListener('change', showHelp);
  fillRoles(); showHelp();
  const m = modal({ title: editing ? `Catégorie « ${c.categorie} »` : 'Nouvelle catégorie', width: 560,
    body: [h('div', { class: 'grid2' }, field('Activité', act), field('Sens', sens)), field('Nom', nom, editing ? 'Tu peux renommer : toutes les opérations liées suivent (le lien se fait par code interne, rien ne se perd).' : null), dl,
      h('div', { class: 'grid2' }, field('Groupe', grp), field('Icône (emoji)', ic)), field('Nature par défaut', nat), field('Rôle dans les calculs', roleSel), roleHelp],
    footer: [editing ? h('button', { class: 'btn danger', onClick: async () => { if (await confirmBox(used ? `${used} opération(s) utilisent cette catégorie : elles restent mais n’auront plus de bouton dédié.` : 'Supprimer cette catégorie ?', { ok: 'Supprimer', danger: true })) { if (await ops([{ e: 'category', op: 'delete', item: { id: c.id, code: c.code, activite: c.activite, sens: c.sens, categorie: c.categorie } }], 'Catégorie supprimée')) m.close(); } } }, icon('trash', 15), 'Supprimer') : null,
      h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'),
      h('button', { class: 'btn primary lg', onClick: async () => {
        if (!nom.value.trim()) return toast('Nom obligatoire', 'error');
        const item = { ...(editing ? { id: c.id, code: c.code } : {}), activite: act.value, sens: sens.value, categorie: nom.value.trim(), groupe: grp.value.trim() || 'Autres', nature: nat.value, icone: ic.value.trim() || '•', role: roleSel.value };
        if (await ops([{ e: 'category', op: 'upsert', item }], editing && item.categorie !== c.categorie ? 'Catégorie renommée' : 'Catégorie enregistrée')) m.close();
      } }, 'Enregistrer')] });
}

// ---------- Mes objectifs (Finance) : budget de dépenses, objectif d'épargne, type de graphique de l'accueil ----------
function goalsCard() {
  return h('div', { class: 'card' }, h('header', null, h('h2', null, 'Mes objectifs'), h('span', { class: 'sub' }, 'pour que l’accueil te dise si tu es dans les clous')),
    h('div', { class: 'grid3' },
      paramInput('Budget de dépenses par mois (€)', 'budget_mensuel', { step: 50, hint: 'Tu es prévenu à 80 % puis à 100 % (laisse vide : pas de budget)' }),
      paramInput('Cashflow cible (€)', 'cashflow_cible', { step: 50, hint: 'Le seuil à garder en poche : tu es prévenu si tes dépenses prévues te font passer dessous (laisse vide : seulement sous 0)' }),
      paramInput('Objectif d’épargne (% des revenus)', 'objectif_epargne', { pctMode: true, step: 1, hint: '20 % si laissé vide' }),
      field('Graphique de l’accueil', segmented([{ value: 'bar', label: 'Barres' }, { value: 'line', label: 'Courbes' }], S.chartType === 'line' ? 'line' : 'bar', (v) => { S.chartType = v; savePrefs(); emit(); }))));
}

// Finance Immo : coordonnées imprimées sur les avis d'échéance, quittances, factures et relances
function bailleurCard() {
  return h('div', { class: 'card' }, h('header', null, h('h2', null, 'Bailleur (documents)'), h('span', { class: 'sub' }, 'apparaît sur les avis d’échéance, quittances, factures et relances')),
    h('div', { class: 'grid3' }, paramInput('Nom du bailleur', 'bailleur_nom', { type: 'text' }), paramInput('Téléphone', 'bailleur_tel', { type: 'text' }), paramInput('E-mail', 'bailleur_email', { type: 'email' })),
    h('div', { class: 'grid3' }, paramInput('Adresse', 'bailleur_adresse', { type: 'text' }), paramInput('Ville (« Fait à … »)', 'bailleur_ville', { type: 'text' }), paramInput('Signature (texte)', 'bailleur_signature', { type: 'text', hint: 'ex. M. Hamdi' })),
    paramInput('Jour limite de paiement par défaut', 'notif_loyer_jour', { step: 1, hint: 'Au-delà de ce jour du mois, une échéance non payée passe « en retard » (modifiable par location)' }));
}

export function render() {
  const general = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Général')),
    h('div', { class: 'grid3' }, paramInput('Prénom', 'nom', { type: 'text' }), paramInput('Taux de change : 1 MAD = … €', 'taux_mad_eur', { step: 0.0001, hint: 'Sert aux nouvelles opérations en MAD' }), paramInput('Part par défaut (opérations sans projet) (%)', 'part_immo', { pctMode: true, step: 1, hint: 'La part se règle par projet dans Immobilier' })),
    fxCard(),
    h('div', { class: 'row-actions', style: { marginTop: '14px' } },
      h('button', { class: 'btn', onClick: async () => { if (await confirmBox('Recalculer chaque opération et relevé en MAD avec le taux réel du jour où elle a eu lieu (disponible depuis mars 2024 ; avant, le taux actuel est utilisé) ? Chaque montant modifié reste annulable dans l’historique.', { ok: 'Recalculer' })) await ops([action('recompute_rates', { mode: 'historique' })], 'Historique MAD recalculé aux taux réels'); } }, icon('repeat', 16), 'Taux réel à la date de chaque opération'),
      h('button', { class: 'btn ghost', onClick: async () => { if (await confirmBox(`Recalculer toutes les opérations et soldes en MAD avec le taux actuel (1 MAD = ${S.P.taux.toFixed(4).replace('.', ',')} €) ?`, { ok: 'Recalculer' })) await ops([action('recompute_rates')], 'Historique MAD recalculé'); } }, 'Appliquer le taux actuel partout'),
      h('span', { class: 'note', style: { alignSelf: 'center' } }, 'Les nouvelles opérations en MAD prennent automatiquement le taux réel de leur date.')));

  // catégories
  const groups = [];
  for (const act of ['Perso', 'Immobilier']) for (const sens of ['Dépense', 'Revenu']) {
    const cs = S.data.categories.filter((c) => c.activite === act && c.sens === sens);
    if (cs.length) groups.push([act, sens, cs]);
  }
  const catCard = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Catégories'), h('span', { class: 'sub' }, 'les boutons de la saisie rapide'), h('div', { class: 'right' }, h('button', { class: 'btn sm', onClick: () => openCategory() }, icon('plus', 15), 'Catégorie'))),
    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '14px' } }, groups.map(([act, sens, cs]) => h('div', null, h('div', { class: 'grp' }, h('i', { class: 'adot ' + act }), `${act} · ${sens === 'Dépense' ? 'Dépenses' : 'Revenus'}`),
      h('div', { class: 'catgrid' }, cs.map((c) => h('button', { class: 'cat', title: `${c.groupe} · ${c.nature}${c.role ? ' · rôle : ' + roleLabel(c.role) : ''}`, onClick: () => openCategory(c) }, h('span', { class: 'em' }, c.icone), c.categorie, c.nature !== 'Courant' ? h('span', { class: 'pill mute' }, c.nature) : null)))))));
  const pname = (id) => ((S.data.projets || []).find((p) => p.id === id) || {}).nom || '— sans projet —';
  const lotCard = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Lots immobiliers'), h('span', { class: 'sub' }, 'regroupés par projet (Immobilier)'), h('div', { class: 'right' }, h('button', { class: 'btn sm', onClick: () => openLot() }, icon('plus', 15), 'Lot'))),
    h('table', { class: 'tbl' }, h('tbody', null, S.lots.filter(isMine).map((l) => h('tr', { class: 'click', onClick: () => openLot(l) }, h('td', null, l.code), h('td', null, l.nom, h('span', { class: 'sub' }, pname(l.projetId))), h('td', { class: 'r num muted' }, l.loyer ? `${l.loyer} MAD` : ''))))));
  const theme = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Langue et affichage')),
    h('div', { class: 'stack' },
      field('Langue', segmented(LANGS, S.lang || 'fr', (v) => { S.lang = v; savePrefs(); setLang(v); emit(); })),
      field('Devise d’affichage', segmented(CURRENCIES.map((c) => ({ value: c.code, label: c.code })), S.displayCur || 'EUR', async (v) => { S.displayCur = v; savePrefs(); const { reload } = await import('../state.js'); reload(); }), 'Les montants en euros sont convertis au taux du jour'),
      h('button', { class: 'btn ghost', onClick: async () => { const { resetLayout } = await import('../enhance.js'); resetLayout(); emit(); toast('Disposition des tableaux réinitialisée'); } }, 'Réinitialiser cartes repliées et ordre des colonnes')));
  const appearance = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Apparence'), h('span', { class: 'sub' }, 'mode et thème de couleur, propres à cet appareil')), appearanceBlock());
  if (isSimple()) {
    const adv = (el) => { if (el) el.classList.add('adv'); return el; };
    return [isPerso ? goalsCard() : null, isImmo ? bailleurCard() : null, h('div', { class: 'row2e' }, accountCard(), notifCard()), appearance, securityCard(), installCard(), adv(dataCard()), adv(general), adv(h('div', { class: 'row2e' }, catCard, h('div', { style: { display: 'flex', flexDirection: 'column', gap: '18px' } }, lotCard, theme)))];
  }
  return [isPerso ? goalsCard() : null, isImmo ? bailleurCard() : null, h('div', { class: 'row2e' }, accountCard(), notifCard()), appearance, securityCard(), dataCard(), installCard(), general, h('div', { class: 'row2e' }, catCard, h('div', { style: { display: 'flex', flexDirection: 'column', gap: '18px' } }, lotCard, theme))];
}

// ---------- Compte et sécurité ----------
function accountCard() {
  const box = h('div', { class: 'stack' }, h('div', { class: 'muted' }, 'Chargement…'));
  const card = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Compte et sécurité')), box);
  (async () => {
    let factors = [];
    try { factors = await listFactors(); } catch { /* hors ligne */ }
    clear(box);
    box.append(
      h('div', { class: 'kv' }, h('span', null, 'Compte'), h('b', null, S.user ? S.user.email : '')),
      h('div', { class: 'kv' }, h('span', null, 'Codes de sécurité (MFA)'), h('b', null, `${factors.length} appareil${factors.length > 1 ? 's' : ''}`)),
      factors.length < 2 ? h('div', { class: 'infobox' }, 'Ajoute un 2ᵉ code de sécurité (autre téléphone, gestionnaire de mots de passe) : sans lui, perdre ton téléphone bloquerait l’accès.') : null,
      h('table', { class: 'tbl' }, h('tbody', null, factors.map((f) => h('tr', null, h('td', null, f.friendly_name || 'Application', h('span', { class: 'sub' }, 'ajouté le ' + new Date(f.created_at).toLocaleDateString('fr-FR'))),
        h('td', { class: 'r' }, factors.length > 1 ? h('button', { class: 'btn sm ghost danger', onClick: async () => { if (await confirmBox(`Retirer « ${f.friendly_name} » ?`, { ok: 'Retirer', danger: true })) { try { await removeFactor(f.id); toast('Retiré'); emit(); } catch (e) { toast(e.message, 'error'); } } } }, icon('trash', 14)) : null))))),
      h('div', { class: 'row-actions' },
        h('button', { class: 'btn', onClick: openAddFactor }, icon('key', 16), 'Ajouter un code de secours'),
        h('button', { class: 'btn', onClick: openPassword }, icon('edit', 16), 'Changer le mot de passe'),
        h('button', { class: 'btn', onClick: logout }, icon('user', 16), 'Se déconnecter'),
        h('button', { class: 'btn ghost danger', onClick: openDeleteAccount }, icon('trash', 16), 'Supprimer mon compte')));
  })();
  return card;
}
async function openAddFactor() {
  let f;
  try { f = await addFactor(); } catch (e) { toast(e.message, 'error'); return; }
  const code = h('input', { type: 'text', inputmode: 'numeric', maxlength: 6, class: 'otp', placeholder: '123456' });
  const err = h('div', { class: 'err' });
  const m = modal({ title: 'Ajouter un code de secours', width: 440, onClose: () => { if (!m.done) sb.auth.mfa.unenroll({ factorId: f.id }).catch(() => {}); }, body: [
    h('p', { class: 'sec' }, 'Scanne ce QR code avec un autre appareil ou un gestionnaire de mots de passe, puis saisis le code affiché.'),
    isIOS() ? h('a', { class: 'btn', href: f.totp.uri }, icon('key', 16), 'Ajouter à l’app d’authentification') : null,
    h('div', { class: 'qr' }, h('img', { src: f.totp.qr_code, width: 170, height: 170, alt: 'QR code' })),
    h('div', { class: 'hint', style: { textAlign: 'center' } }, 'Clé : ', h('code', { class: 'secret' }, f.totp.secret.replace(/(.{4})/g, '$1 ').trim())),
    field('Code à 6 chiffres', code), err],
  footer: [h('span', { class: 'sp' }), h('button', { class: 'btn primary', onClick: async () => { try { await verifyFactor(f.id, code.value.trim()); m.done = true; m.close(); toast('Code de secours ajouté'); emit(); } catch (e) { err.textContent = e.message; } } }, 'Activer')] });
}
function openPassword() {
  const p1 = h('input', { type: 'password', autocomplete: 'new-password' }), p2 = h('input', { type: 'password', autocomplete: 'new-password' });
  const err = h('div', { class: 'err' });
  const m = modal({ title: 'Changer le mot de passe', width: 420, body: [field('Nouveau mot de passe (12 caractères min.)', p1), field('Confirmation', p2), err],
    footer: [h('span', { class: 'sp' }), h('button', { class: 'btn primary', onClick: async () => { if (p1.value !== p2.value) { err.textContent = 'Les deux saisies diffèrent.'; return; } try { await changePassword(p1.value); m.close(); toast('Mot de passe modifié'); } catch (e) { err.textContent = e.message; } } }, 'Enregistrer')] });
}

// ---------- Notifications ----------
const NOTIFS = [
  ['loyers', 'Loyers en retard / à encaisser'],
  ['budget', 'Budget du mois : prévenu à 80 % puis à 100 %'], ['projection', 'Cashflow prévu : prévenu si tes dépenses à venir passent sous ta cible'], ['saisie', 'Rappel de saisie (20 h)'], ['recurrents', 'Opérations récurrentes à générer'], ['releve', 'Relevé de soldes de fin de mois'],
  ['echeances', 'Échéances (impôts, taxe foncière, assurances…)'],
  ['elec', 'Facture d’électricité de l’immeuble (du 1er au 3 du mois)'], ['imports', 'Opérations importées à valider (lundi)'],
];
function notifCard() {
  const P = Object.fromEntries(S.data.params.map((p) => [p.cle, p.valeur]));
  const devBox = h('div', { class: 'stack' }, h('div', { class: 'muted' }, 'Vérification…'));
  const card = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Notifications'), h('span', { class: 'sub' }, 'sur iPhone, Windows et navigateur')), devBox,
    h('div', { class: 'toggles' }, NOTIFS.filter(([k]) => notifVisible(k)).map(([k, label]) => h('label', { class: 'tg' }, h('span', null, label),
      (() => { const t = h('button', { type: 'button', class: 'toggle' + ((P['notif_' + k] ?? 'Oui') !== 'Non' ? ' on' : ''), role: 'switch' });
        t.addEventListener('click', async () => { const on = !t.classList.contains('on'); t.classList.toggle('on', on); await ops([setParam('notif_' + k, on ? 'Oui' : 'Non')]); }); return t; })()))),
    h('div', { class: 'grid3', style: { marginTop: '12px' } }, paramInput('Heure du point du matin', 'notif_heure', { step: 1 }), paramInput('Loyer en retard à partir du', 'notif_loyer_jour', { step: 1, hint: 'jour du mois' }), paramInput('Rappel de saisie après', 'notif_saisie_jours', { step: 1, hint: 'jours sans saisie' })));
  (async () => {
    const st = await pushStatus().catch(() => ({ supported: false }));
    clear(devBox);
    if (st.needInstall) devBox.append(h('div', { class: 'infobox' }, 'Sur iPhone, les notifications ne fonctionnent que depuis l’app installée : Safari › bouton Partager › « Sur l’écran d’accueil », puis ouvre Cockpit depuis l’icône.'));
    else if (!st.supported) devBox.append(h('div', { class: 'note' }, 'Ce navigateur ne gère pas les notifications.'));
    else if (CONFIG.vapid.startsWith('__')) devBox.append(h('div', { class: 'note' }, 'Notifications pas encore configurées sur le serveur.'));
    else devBox.append(h('div', { class: 'row-actions' },
      st.subscribed ? h('span', { class: 'pill good' }, icon('check', 13), 'Activées sur cet appareil') : h('button', { class: 'btn primary', onClick: async () => { try { await enablePush(); toast('Notifications activées sur cet appareil'); emit(); } catch (e) { toast(e.message, 'error'); } } }, icon('alert', 16), 'Activer sur cet appareil'),
      st.subscribed ? h('button', { class: 'btn', onClick: async () => { try { const r = await testPush(); toast(r && r.sent ? `Notification de test envoyée (${r.sent} appareil${r.sent > 1 ? 's' : ''})` : 'Aucun appareil joignable'); } catch (e) { toast(e.message, 'error'); } } }, 'Tester') : null,
      st.subscribed ? h('button', { class: 'btn ghost', onClick: async () => { await disablePush(); toast('Désactivées sur cet appareil'); emit(); } }, 'Désactiver') : null));
    try {
      const devs = await listDevices();
      if (devs.length) devBox.append(h('div', { class: 'note' }, 'Appareils abonnés : ', devs.map((d, i) => h('span', null, i ? ' · ' : '', d.label || 'appareil', d.fail_count ? ' (injoignable)' : '', ' ', h('a', { href: '#', onClick: async (e) => { e.preventDefault(); await removeDevice(d.id); emit(); } }, '×')))));
    } catch { /* ignore */ }
  })();
  return card;
}

// ---------- Données et sauvegardes ----------
function dataCard() {
  const pts = h('div', null, h('div', { class: 'muted' }, 'Chargement…'));
  const ext = h('div');
  const card = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Données et sauvegardes')),
    h('div', { class: 'sec', style: { marginBottom: '12px' } }, 'Tes données sont dans la base centrale (Supabase, Europe). Chaque modification est enregistrée dans un historique, un instantané complet est pris chaque nuit, et une copie chiffrée est conservée hors de Supabase.'),
    h('div', { class: 'row-actions' },
      h('button', { class: 'btn primary', onClick: () => exportExcel() }, icon('sheet', 16), 'Exporter en Excel'),
      h('button', { class: 'btn', onClick: importExcel }, icon('folder', 16), 'Restaurer depuis un fichier Excel'),
      h('button', { class: 'btn', onClick: openHistory }, icon('undo', 16), 'Historique des modifications'),
      h('button', { class: 'btn', onClick: async () => { try { await createRestorePoint(); toast('Point de restauration créé'); drawPts(); } catch (e) { toast(e.message, 'error'); } } }, icon('save', 16), 'Créer un point de restauration')),
    h('div', { class: 'row2e', style: { marginTop: '16px' } }, h('div', null, h('div', { class: 'grp' }, 'Points de restauration (base)'), pts), h('div', null, h('div', { class: 'grp' }, 'Sauvegardes externes chiffrées'), ext)));
  const drawPts = async () => {
    try {
      const list = await listRestorePoints();
      clear(pts);
      pts.append(list.length ? h('table', { class: 'tbl' }, h('tbody', null, list.slice(0, 8).map((p) => h('tr', null, h('td', null, new Date(p.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }), h('span', { class: 'sub' }, `${p.label} · ${p.rows} lignes`)),
        h('td', { class: 'r' }, h('button', { class: 'btn sm', onClick: async () => { if (await backToPoint(p)) drawPts(); } }, 'Revenir ici')))))) : empty('Aucun point pour l’instant', 'Un instantané est pris automatiquement chaque nuit.'));
    } catch (e) { clear(pts); pts.append(h('div', { class: 'note' }, e.message)); }
  };
  drawPts();
  (async () => {
    if (!backupsEnabled()) { ext.append(h('div', { class: 'note' }, 'Non configurées.')); return; }
    try {
      const list = await listBackups();
      ext.append(list.length ? h('table', { class: 'tbl' }, h('tbody', null, list.slice(0, 8).map((b) => h('tr', null, h('td', null, b.key, h('span', { class: 'sub' }, `${Math.round(b.size / 1024)} Ko`)),
        h('td', { class: 'r', style: { whiteSpace: 'nowrap' } }, h('button', { class: 'btn sm', title: 'Télécharger en Excel', onClick: () => downloadBackup(b.key).catch((e) => toast(e.message, 'error')) }, icon('sheet', 14)), ' ',
          h('button', { class: 'btn sm', onClick: () => restoreBackup(b.key).catch((e) => toast(e.message, 'error')) }, 'Restaurer')))))) : empty('Aucune sauvegarde', 'La première sera faite cette nuit.'));
    } catch (e) { ext.append(h('div', { class: 'note' }, e.message)); }
  })();
  return card;
}

function installCard() {
  if (isStandalone()) return null;
  return h('div', { class: 'card' }, h('header', null, h('h2', null, 'Installer l’application')),
    isIOS() ? h('ol', { class: 'steps' }, h('li', null, 'Dans Safari, touche le bouton Partager (carré avec une flèche).'), h('li', null, 'Choisis « Sur l’écran d’accueil », puis « Ajouter ».'), h('li', null, 'Ouvre Cockpit depuis l’icône : plein écran, notifications possibles.'))
      : h('ol', { class: 'steps' }, h('li', null, 'Dans Edge : menu « … » › Applications › « Installer Cockpit » (ou l’icône ⊕ dans la barre d’adresse).'), h('li', null, 'Cockpit apparaît dans le menu Démarrer et peut être épinglé à la barre des tâches.')));
}

// ---------- Taux de change réel ----------
function fxCard() {
  const P = Object.fromEntries(S.data.params.map((p) => [p.cle, p.valeur]));
  const auto = (P.taux_auto ?? 'Oui') !== 'Non';
  const info = h('span', { class: 'muted' }, 'Taux du marché : chargement…');
  const t = h('button', { type: 'button', class: 'toggle' + (auto ? ' on' : ''), role: 'switch', 'aria-checked': String(auto) });
  t.addEventListener('click', async () => { const on = !t.classList.contains('on'); t.classList.toggle('on', on); await ops([setParam('taux_auto', on ? 'Oui' : 'Non')], on ? 'Taux mis à jour automatiquement chaque jour' : 'Taux manuel'); });
  sb.from('fx_rates').select('date,rate,source').eq('pair', 'MAD/EUR').order('date', { ascending: false }).limit(1).then(({ data }) => {
    const r = data && data[0];
    clear(info);
    info.append(r ? `Taux réel du ${new Date(r.date + 'T12:00:00').toLocaleDateString('fr-FR')} : 1 MAD = ${Number(r.rate).toFixed(5).replace('.', ',')} € (1 € = ${(1 / r.rate).toFixed(3).replace('.', ',')} MAD) · source ${r.source.replace(' (historique)', '')}` : 'Taux du marché indisponible pour le moment');
  });
  return h('div', { class: 'fxbox' }, h('b', null, `1 MAD = ${S.P.taux.toFixed(4).replace('.', ',')} €`), info, h('label', { class: 'split', style: { marginLeft: 'auto', fontWeight: 600, fontSize: '13px' } }, 'Mise à jour automatique', t));
}

// ---------- Suppression du compte ----------
function openDeleteAccount() {
  const input = h('input', { type: 'text', placeholder: 'SUPPRIMER', autocomplete: 'off' });
  const go = h('button', { class: 'btn danger', disabled: true }, 'Supprimer définitivement');
  input.addEventListener('input', () => { go.disabled = input.value.trim() !== 'SUPPRIMER'; });
  go.addEventListener('click', async () => {
    go.disabled = true;
    const { error } = await sb.rpc('delete_my_account', { p_confirm: 'SUPPRIMER' });
    if (error) { toast(error.message, 'error'); go.disabled = false; return; }
    toast('Compte supprimé. Toutes tes données ont été effacées.');
    await sb.auth.signOut().catch(() => {});
  });
  const m = modal({ title: 'Supprimer mon compte', width: 480, body: [
    h('div', { class: 'infobox', style: { background: 'var(--crit-bg)', color: 'var(--crit-ink)' } }, 'Toutes tes données (opérations, factures, locataires, historique, points de restauration) seront effacées définitivement, sur tous tes appareils. Les sauvegardes externes sont effacées lors de la sauvegarde suivante.'),
    h('p', { class: 'sec' }, 'Conseil : exporte d’abord tes données en Excel (Paramètres › Données).'),
    field('Pour confirmer, tape SUPPRIMER', input)],
  footer: [h('span', { class: 'sp' }), h('button', { class: 'btn', onClick: () => m.close() }, 'Annuler'), go] });
}
