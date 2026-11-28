// Carte « Briefing du matin » des Paramètres : activer, choisir les catégories, régler les centres d'intérêt, voir un exemple.
import { h, icon } from '../util.js';
import { S, ops, setParam, emit } from '../state.js';
import { modal, field, toast, toggle } from '../ui.js';
import { CATEGORIES, CAT_BY_ID, ALL_CATEGORY_IDS, DEFAULT_INTERETS, composeBriefing, portfolioDay } from '../actus.js';
import { N, loadNews, paramOf, enabledCategories, personalKeywords } from './news.js';
import { M } from '../market.js';

async function preview() {
  await loadNews(true);
  const items = N.items;
  if (!items.length) return toast('Pas encore d’actualités : la première collecte a lieu le matin (ou clique sur Actualiser dans l’écran Actualités).', 'error');
  // variation du portefeuille d'après les cours déjà chargés (prix / veille)
  const cours = {};
  for (const [s, q] of Object.entries(M.quotes || {})) if (q && q.prix > 0) cours[s] = { prix: q.prix, veille: q.variation != null ? q.prix / (1 + q.variation) : q.prix, devise: q.devise };
  const fxOf = (d) => (d === 'EUR' ? 1 : d === 'MAD' ? S.P.taux : S.fx[d] || null);
  const pfDay = portfolioDay(S.data.ordres || [], cours, fxOf);
  const b = composeBriefing({ marches: N.marches, pfDay, items, keywords: personalKeywords(), categories: enabledCategories(), today: S.today });
  modal({ title: 'Exemple de notification', sub: 'Ce que tu recevrais ce matin, avec les actualités du moment', width: 520, body: [
    h('div', { class: 'notifprev' }, h('div', { class: 'npt' }, b.title), h('div', { class: 'npb' }, b.body || 'Aucune actualité dans les catégories choisies.')),
    b.why && b.why.length ? h('div', { class: 'note' }, `Choisi pour toi : ${[...new Set(b.why)].join(', ')}.`) : null,
    h('div', { class: 'note' }, `${b.body.length} caractères. Un appui ouvre l’écran Actualités.`)],
  footer: [h('span', { class: 'sp' }), h('a', { class: 'btn primary', href: '#/news', onClick: (e) => e.target.closest('.overlay') && e.target.closest('.overlay').remove() }, 'Ouvrir Actualités')] });
}

export function newsSettingsCard() {
  const on = paramOf('notif_actus', 'Oui') !== 'Non';
  const cats = enabledCategories();
  const t = toggle(on, async (v) => { await ops([setParam('notif_actus', v ? 'Oui' : 'Non')], v ? 'Briefing du matin activé' : 'Briefing du matin désactivé'); });
  const chips = CATEGORIES.map((c) => {
    const b = h('button', { type: 'button', class: 'chipbtn' + (cats.includes(c.id) ? ' on' : ''), 'aria-pressed': String(cats.includes(c.id)) }, `${c.mark} ${c.label}`);
    b.addEventListener('click', async () => {
      const cur = enabledCategories();
      const next = cur.includes(c.id) ? cur.filter((x) => x !== c.id) : [...cur, c.id];
      if (!next.length) return toast('Garde au moins une catégorie.', 'error');
      await ops([setParam('actus_categories', ALL_CATEGORY_IDS.filter((x) => next.includes(x)).join(','))], 'Catégories du briefing enregistrées');
    });
    return b;
  });
  const area = h('textarea', { rows: 3, placeholder: DEFAULT_INTERETS, 'aria-label': 'Centres d’intérêt' }, paramOf('actus_interets', DEFAULT_INTERETS));
  area.addEventListener('change', async () => { await ops([setParam('actus_interets', area.value.trim())], 'Centres d’intérêt enregistrés'); });
  const hour = paramOf('notif_heure', '8');
  return h('div', { class: 'card' }, h('header', null, h('h2', null, 'Briefing du matin'), h('span', { class: 'sub' }, `notification chaque matin à ${hour} h (Paris)`)),
    h('label', { class: 'tg', style: { marginBottom: '12px' } }, h('span', null, 'Recevoir le briefing (marchés + politique, sport, finance…)'), t),
    h('div', { class: 'grp' }, 'Catégories'), h('div', { class: 'chips', style: { marginBottom: '12px' } }, chips),
    field('Mes centres d’intérêt (séparés par des virgules)', area, 'Ils s’ajoutent à tes titres de bourse, tes clients et ton immeuble : un article qui les mentionne remonte dans le briefing.'),
    h('div', { class: 'row-actions', style: { marginTop: '12px' } }, h('button', { class: 'btn', type: 'button', onClick: preview }, icon('bell', 15), 'Voir un exemple'), h('a', { class: 'btn ghost', href: '#/news' }, 'Ouvrir les actualités'),
      h('span', { class: 'note', style: { alignSelf: 'center' } }, 'L’heure se règle dans Notifications (« Heure du point du matin »).')));
}
