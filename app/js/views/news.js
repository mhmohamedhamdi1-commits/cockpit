// Écran « Actualités » : marchés du jour, « Pour toi » (articles liés à tes titres, clients, immeuble, centres d'intérêt),
// puis toutes les actualités par catégorie. Titres et liens seulement : le texte des articles reste chez les éditeurs.
import { h, icon, eur, clear } from '../util.js';
import { S, emit } from '../state.js';
import { sb } from '../supa.js';
import { segmented, empty, toast } from '../ui.js';
import { CATEGORIES, CAT_BY_ID, ALL_CATEGORY_IDS, MARCHES, DEFAULT_INTERETS, keywordsFromData, forYou, rank, ago, marketVar, pctSigned, formatMarche } from '../actus.js';
import { portfolioNow, ensureQuotes } from '../market.js';

export function meta() { return { title: 'Actualités', sub: 'Ton briefing : politique, sport, finance… lié à tes projets', period: false, immoToggle: false }; }
export function badge() { return 0; }

const CACHE = 'cockpit.news.v1';
export const N = { items: [], marches: [], loadedAt: 0, loading: false, refreshing: false, error: '', tab: 'all', booted: false };

function boot() {
  if (N.booted) return; N.booted = true;
  try { const c = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (c && Array.isArray(c.items)) { N.items = c.items; N.marches = c.marches || []; N.loadedAt = c.at || 0; } } catch { /* cache illisible */ }
}
// Charge les tables communes `actus` et `marches` ; hors ligne : on garde les dernières actualités enregistrées sur l'appareil
export async function loadNews(force = false) {
  boot();
  if (N.loading || (!force && Date.now() - N.loadedAt < 120000 && N.items.length)) return;
  N.loading = true; N.error = '';
  try {
    const since = new Date(Date.now() - 5 * 864e5).toISOString();
    const [a, m] = await Promise.all([
      sb.from('actus').select('source,categorie,titre,lien,resume,publie,fetched_at').gte('publie', since).order('publie', { ascending: false }).limit(500),
      sb.from('marches').select('code,label,prix,veille,devise,maj'),
    ]);
    if (a.error) throw a.error;
    N.items = a.data || []; N.marches = (m.data || []).map((x) => ({ ...x, prix: Number(x.prix), veille: x.veille == null ? null : Number(x.veille) }));
    N.loadedAt = Date.now();
    try { localStorage.setItem(CACHE, JSON.stringify({ at: N.loadedAt, items: N.items.slice(0, 220), marches: N.marches })); } catch { /* stockage plein */ }
  } catch (e) { N.error = navigator.onLine ? (e.message || 'Actualités indisponibles') : 'Hors ligne'; }
  N.loading = false;
  if (S.route === 'news') emit();
}
// Bouton « Actualiser » : demande une collecte immédiate des flux (au plus toutes les 10 minutes) puis recharge
export async function refreshNews() {
  boot();
  if (N.refreshing) return;
  N.refreshing = true; emit();
  try {
    const { data, error } = await sb.functions.invoke('rappels', { body: { refresh_actus: true } });
    if (error) throw new Error(error.message || 'Collecte impossible');
    if (data && data.skipped) toast('Actualités déjà à jour (collecte il y a moins de 10 minutes)');
    else if (data && data.error) throw new Error(data.error);
    else toast(`Actualités mises à jour${data && data.articles ? ` : ${data.articles} articles` : ''}`);
  } catch (e) { toast(navigator.onLine ? e.message : 'Hors ligne : dernières actualités enregistrées affichées', 'error'); }
  N.refreshing = false;
  N.loadedAt = 0; await loadNews(true); emit();
}

export const paramOf = (k, d = '') => { const p = (S.data.params || []).find((x) => x.cle === k); return p && p.valeur !== '' ? p.valeur : d; };
export const enabledCategories = () => { const l = paramOf('actus_categories', '').split(',').map((x) => x.trim()).filter((x) => CAT_BY_ID[x]); return l.length ? l : ALL_CATEGORY_IDS; };
export const personalKeywords = () => keywordsFromData(S.data, paramOf('actus_interets', DEFAULT_INTERETS));

// Variation du portefeuille sur la journée, d'après les cours du jour (variation de chaque ligne)
function portfolioMove() {
  const pf = portfolioNow();
  const open = pf.open.filter((p) => p.value != null);
  if (!open.length) return null;
  const delta = open.reduce((s, p) => s + (p.change != null && p.change > -1 ? p.value * p.change / (1 + p.change) : 0), 0);
  const total = open.reduce((s, p) => s + p.value, 0);
  return { value: total, delta, pct: total - delta > 0 ? delta / (total - delta) : 0 };
}

const pill = (cls, txt) => h('span', { class: 'pill ' + cls }, txt);
function article(it, { reasons = true } = {}) {
  const c = CAT_BY_ID[it.categorie] || { short: '', mark: '' };
  return h('a', { class: 'news-item', href: it.lien, target: '_blank', rel: 'noopener noreferrer' },
    h('div', { class: 'nt' }, it.titre),
    h('div', { class: 'nm' }, h('span', { class: 'ns' }, it.source), h('span', null, ago(it.publie)), pill('mute', `${c.mark} ${c.short}`),
      ...(reasons && it.reasons ? it.reasons.map((r) => pill('info', r)) : [])),
    h('div', { class: 'nx' }, icon('right', 14)));
}

function marketsCard() {
  const tiles = N.marches.map((m) => {
    const meta = MARCHES.find((x) => x.code === m.code) || {};
    const v = marketVar(m);
    const val = meta.type === 'change' ? m.prix.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(m.prix).toLocaleString('fr-FR');
    return h('div', { class: 'mk-tile' }, h('div', { class: 'mk-l' }, m.label), h('div', { class: 'mk-v num' }, val),
      meta.type === 'change' ? h('div', { class: 'mk-d muted' }, v == null ? '' : `${pctSigned(v)} sur la veille`) : h('div', { class: 'mk-d ' + (v == null ? 'muted' : v >= 0 ? 'pos' : 'neg') }, v == null ? '—' : pctSigned(v)));
  });
  const pm = portfolioMove();
  if (pm) tiles.push(h('div', { class: 'mk-tile pf' }, h('div', { class: 'mk-l' }, 'Mon portefeuille'), h('div', { class: 'mk-v num' }, eur(pm.value)),
    h('div', { class: 'mk-d ' + (pm.delta >= 0 ? 'pos' : 'neg') }, `${pctSigned(pm.pct)} · ${pm.delta >= 0 ? '+' : '−'}${eur(Math.abs(pm.delta))}`)));
  return h('div', { class: 'card' }, h('header', null, h('h2', null, 'Marchés'), h('span', { class: 'sub' }, N.marches.length ? `mis à jour ${ago(N.marches.reduce((m, x) => (x.maj > m ? x.maj : m), ''))}` : '')),
    tiles.length ? h('div', { class: 'mk-strip' }, tiles) : empty('Marchés indisponibles', 'Les cours des indices apparaissent après la première collecte du matin.'));
}

export function render() {
  boot(); ensureQuotes();
  if (!N.loading && (!N.loadedAt || Date.now() - N.loadedAt > 120000)) setTimeout(() => loadNews(), 0);
  const cats = enabledCategories();
  const kw = personalKeywords();
  const items = N.items.filter((i) => Date.parse(i.publie) > Date.now() - 4 * 864e5);
  const head = h('div', { class: 'card newshead' }, h('header', null, h('h2', null, 'Briefing'),
    h('span', { class: 'sub' }, N.loadedAt ? `${items.length} actualités · collectées ${ago(new Date(N.loadedAt).toISOString())}` : 'chargement…'),
    h('div', { class: 'right' }, h('button', { class: 'btn', type: 'button', disabled: N.refreshing, onClick: refreshNews }, icon('repeat', 15), N.refreshing ? 'Collecte…' : 'Actualiser'))),
    N.error ? h('div', { class: 'infobox', style: { background: 'var(--warn-bg)', color: 'var(--warn-ink)' } }, N.error === 'Hors ligne' ? 'Hors ligne : voici les dernières actualités enregistrées sur cet appareil.' : `Actualités indisponibles pour le moment (${N.error}).`) : null,
    h('details', { class: 'details' }, h('summary', null, icon('right', 14), 'D’où viennent ces actualités ?'),
      h('div', { class: 'note' }, 'Titres et liens des médias (Le Monde, Le Figaro, franceinfo, BFM, RMC Sport, Hespress, TelQuel…) : le texte des articles reste sur leur site. Les articles « Pour toi » sont choisis d’après tes titres de bourse, tes clients, ton immeuble et tes centres d’intérêt (Paramètres › Briefing du matin).')));
  if (!items.length) {
    return [head, h('div', { class: 'card' }, empty('Aucune actualité pour l’instant', N.loading ? 'Chargement…' : 'La première collecte a lieu le matin, une heure avant ton point du matin. Tu peux la lancer maintenant.', h('button', { class: 'btn primary', type: 'button', onClick: refreshNews }, icon('repeat', 15), 'Actualiser maintenant')))];
  }
  const mine = forYou(items, kw, { n: 8, categories: cats });
  const forYouCard = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Pour toi'), h('span', { class: 'sub' }, 'en lien avec tes projets et ton quotidien')),
    mine.length ? h('div', { class: 'news-list' }, mine.map((i) => article(i))) : empty('Rien de particulier', 'Aucune actualité liée à tes données pour le moment.'));
  const tabs = [{ value: 'all', label: 'Tout' }, ...CATEGORIES.filter((c) => cats.includes(c.id)).map((c) => ({ value: c.id, label: c.short }))];
  if (!tabs.some((t) => t.value === N.tab)) N.tab = 'all';
  const listBox = h('div', { class: 'news-list' });
  const draw = () => {
    clear(listBox);
    const list = rank(items, kw, Date.now(), N.tab === 'all' ? cats : [N.tab]).sort((a, b) => (a.publie < b.publie ? 1 : -1)).slice(0, 60);
    if (!list.length) listBox.append(empty('Aucun article', 'Rien dans cette catégorie pour le moment.'));
    else for (const i of list) listBox.append(article(i, { reasons: N.tab === 'all' }));
  };
  draw();
  const all = h('div', { class: 'card' }, h('header', null, h('h2', null, 'Toutes les actualités'), h('span', { class: 'sub' }, 'du plus récent au plus ancien')),
    h('div', { class: 'chartctl' }, segmented(tabs, N.tab, (v) => { N.tab = v; draw(); }, 'sm')), listBox);
  return [head, marketsCard(), forYouCard, all];
}
