// Moteur de recommandations (app/js/reco.js) et assistant IA (app/js/ia.js) : règles, cas limites, données immobilières.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planArgent, analyseTitre, meilleuresIdees, replisTemporaires, diagnosticPortefeuille, scoreIpo, analyseAnnonce, mensualite, classerZones, capaciteAchat, liensAnnonces, PROFILS } from '../app/js/reco.js';
import { buildRequest, parseResponse, buildPrompt, cleValide, FOURNISSEURS } from '../app/js/ia.js';
import IMMO from '../app/js/reco-immo-data.js';

const base = { liquide: 40000, bloque: 5000, bourse: 10000, immo: 120000, depMensuelles: 2500, revMensuels: 5200, epargneMensuelle: 1500, salaireAnnuel: 60000, tmi: 0.3, profil: 'equilibre', moisPrecaution: 6, besoinsCourtTerme: 0, pea: 5000 };

test('plan : précaution = mois × dépenses, excédent = argent qui dort, allocation = 100 %', () => {
  const p = planArgent(base);
  assert.equal(p.precautionCible, 15000);
  assert.equal(p.precautionManque, 0);
  assert.equal(p.excedent, 25000);
  assert.ok(Math.abs(p.allocation.reduce((s, a) => s + a.pct, 0) - 1) < 1e-9);
  assert.ok(Math.abs(p.allocation.reduce((s, a) => s + a.montant, 0) - 25000) <= p.allocation.length, 'les montants répartissent tout l’excédent');
  assert.ok(p.actions.some((a) => /dorment/.test(a.titre)), 'action « argent qui dort »');
  assert.ok(p.actions.some((a) => /PER/.test(a.titre) && a.kind === 'good'), 'PER intéressant à 30 %');
  assert.ok(p.economieImpot > 0 && p.economieImpot <= p.plafondPer * 0.3 + 1);
  assert.ok(p.projection[10].investi > p.projection[10].dort, 'investir bat l’argent qui dort sur 10 ans');
});

test('plan : précaution incomplète → priorité 1, pas d’argent qui dort ; besoins à court terme réservés', () => {
  const p = planArgent({ ...base, liquide: 9000 });
  assert.equal(p.precautionManque, 6000); assert.equal(p.excedent, 0);
  assert.match(p.actions[0].titre, /Compléter l’épargne de précaution/);
  assert.ok(!p.actions.some((a) => /dorment/.test(a.titre)));
  const q = planArgent({ ...base, besoinsCourtTerme: 10000 });
  assert.equal(q.excedent, 15000);
  assert.ok(q.actions.some((a) => /projets à moins de 2 ans/.test(a.titre)));
});

test('plan : PER retiré sous 30 % de TMI (reporté sur les ETF) ; gros excédent investi en 6 fois', () => {
  const p = planArgent({ ...base, tmi: 0.11, liquide: 100000 });
  assert.ok(!p.allocation.some((a) => a.id === 'per'));
  assert.ok(p.actions.some((a) => /PER : peu intéressant/.test(a.titre)));
  assert.ok(p.actions.some((a) => /en 6 fois/.test(a.titre)));
  for (const k of Object.keys(PROFILS)) assert.ok(planArgent({ ...base, profil: k }).allocation.length >= 3, k);
  assert.equal(planArgent({ ...base, profil: 'inconnu' }).profil, 'equilibre');
});

test('plan : précaution incomplète → 70 % de l’épargne du mois dessus, durée affichée, le reste investi', () => {
  const p = planArgent({ ...base, liquide: 3000, epargneMensuelle: 3500 });
  assert.equal(p.mensuelPrecaution, 2450); assert.equal(p.moisPrecautionRestants, 5);
  assert.equal(p.mensuelInvesti, Math.round(1050 * 0.85));
  assert.match(p.actions[0].texte, /Verse 2\u00a0450\u00a0€ par mois : objectif atteint en 5 mois/);
  const c = planArgent({ ...base, liquide: 3000, concentration: { nom: 'Intel', part: 0.56, latentPct: -0.54 }, bourse: 36000 });
  const a = c.actions.find((x) => /Intel/.test(x.titre));
  assert.match(a.texte, /≈ 14\u00a0760\u00a0€ pour revenir à 15 %/); assert.match(a.texte, /épargne de précaution/); assert.match(a.texte, /moins-value/);
});

test('diagnostic : action américaine déclarée en PEA signalée (non éligible)', () => {
  const d = diagnosticPortefeuille([{ symbole: 'GOOGL', nom: 'Alphabet', type: 'Action', valeur: 1000, compte: 'PEA' }, { symbole: 'MC.PA', nom: 'ACME', type: 'Action', valeur: 1000, compte: 'PEA' }, { symbole: 'CW8.PA', nom: 'MSCI World', type: 'ETF', valeur: 1000, compte: 'PEA' }]);
  const w = d.points.find((p) => /non éligible au PEA/.test(p.texte));
  assert.ok(w && /Alphabet/.test(w.texte) && !/ACME/.test(w.texte));
});

test('plan : alertes de concentration et absence d’ETF ; patrimoine très immobilier', () => {
  const p = planArgent({ ...base, concentration: { nom: 'Airbus', part: 0.6 }, aEtf: false, immo: 900000 });
  assert.ok(p.actions.some((a) => /concentrée sur Airbus/.test(a.titre)));
  assert.ok(p.actions.some((a) => /Pas de socle ETF/.test(a.titre)));
  assert.ok(p.actions.some((a) => /très immobilier/.test(a.titre)));
});

test('analyse d’un titre : achat, opportunité (repli), éviter, alléger, données insuffisantes', () => {
  const buy = analyseTitre({ prix: 100, cible: 125, nbAnalystes: 20, recoMoyenne: 1.8, haut52: 105 });
  assert.equal(buy.signal, 'acheter'); assert.ok(Math.abs(buy.upside - 0.25) < 1e-9);
  assert.equal(analyseTitre({ prix: 100, cible: 125, nbAnalystes: 20, recoMoyenne: 1.8, haut52: 105 }, { detenu: true, poids: 0.1 }).signal, 'renforcer');
  const dip = analyseTitre({ prix: 60, cible: 85, nbAnalystes: 25, recoMoyenne: 2.1, haut52: 100, marge: 0.1 });
  assert.equal(dip.signal, 'opportunite'); assert.ok(dip.raisons.some((r) => /40 % sous son plus haut/.test(r)));
  const held = analyseTitre({ prix: 60, cible: 85, nbAnalystes: 25, recoMoyenne: 2.1, haut52: 100, marge: 0.1 }, { detenu: true, poids: 0.1 });
  assert.equal(held.signal, 'renforcer'); assert.ok(held.raisons.some((r) => /Repli temporaire/.test(r)));
  assert.equal(analyseTitre({ prix: 100, cible: 85, nbAnalystes: 12, recoMoyenne: 3.7, haut52: 130 }).signal, 'eviter');
  assert.equal(analyseTitre({ prix: 100, cible: 85, nbAnalystes: 12, recoMoyenne: 3.7, haut52: 130 }, { detenu: true }).signal, 'vendre');
  assert.equal(analyseTitre({ prix: 100, cible: 130, nbAnalystes: 12, recoMoyenne: 1.8, haut52: 110 }, { detenu: true, poids: 0.4 }).signal, 'alleger');
  assert.equal(analyseTitre({ prix: 100, nbAnalystes: 1 }).signal, 'inconnu');
  assert.equal(analyseTitre({ prix: 60, cible: 85, nbAnalystes: 25, recoMoyenne: 2.1, haut52: 100, marge: -0.2 }).signal, 'surveiller', 'non rentable : pas d’opportunité');
});

test('idées : seulement des titres non détenus, opportunités d’abord ; replis triés par baisse', () => {
  const items = [
    { symbole: 'A', prix: 100, cible: 130, nbAnalystes: 20, recoMoyenne: 1.7, haut52: 102 },
    { symbole: 'B', prix: 50, cible: 75, nbAnalystes: 20, recoMoyenne: 2.0, haut52: 90 },
    { symbole: 'C', prix: 100, cible: 90, nbAnalystes: 20, recoMoyenne: 3.8, haut52: 120 },
    { symbole: 'D', prix: 70, cible: 100, nbAnalystes: 20, recoMoyenne: 1.9, haut52: 100 },
  ];
  const ideas = meilleuresIdees(items, new Set(['D']));
  assert.deepEqual(ideas.map((x) => x.symbole), ['B', 'A']);
  assert.deepEqual(replisTemporaires(items).map((x) => x.symbole), ['B', 'D']);
  const semis = Array.from({ length: 6 }, (_, k) => ({ symbole: 'S' + k, secteur: 'Technology', prix: 50, cible: 80, nbAnalystes: 20, recoMoyenne: 1.5, haut52: 90 }));
  const mix = meilleuresIdees([...semis, { symbole: 'H', secteur: 'Healthcare', prix: 100, cible: 125, nbAnalystes: 20, recoMoyenne: 1.8, haut52: 102 }]);
  assert.equal(mix.filter((x) => x.secteur === 'Technology').length, 3, 'au plus 3 idées par secteur'); assert.ok(mix.some((x) => x.symbole === 'H'));
});

test('diagnostic du portefeuille : concentration, part d’ETF, secteur dominant', () => {
  const d = diagnosticPortefeuille([{ symbole: 'AIR.PA', nom: 'Airbus', type: 'Action', valeur: 7000, secteur: 'Industrie' }, { symbole: 'CW8', nom: 'MSCI World', type: 'ETF', valeur: 3000, secteur: 'ETF / fonds diversifiés' }]);
  assert.equal(d.concentration.symbole, 'AIR.PA'); assert.ok(Math.abs(d.concentration.part - 0.7) < 1e-9);
  assert.ok(d.points.some((p) => p.kind === 'warn' && /Airbus pèse 70 %/.test(p.texte)));
  assert.ok(d.points.some((p) => /30 % en ETF/.test(p.texte)));
  assert.equal(diagnosticPortefeuille([]).total, 0);
});

test('IPO : grosse opération en hausse = à étudier ; penny stock en baisse = prudence', () => {
  assert.ok(scoreIpo({ montant: 81e9, perf: 0.2, prixIntro: 83 }).score >= 3);
  const bad = scoreIpo({ montant: 8e6, perf: -0.4, prixIntro: 4 });
  assert.ok(bad.score < 1); assert.match(bad.conseil, /Prudence/);
});

test('annonce : rendements, mensualité, cash-flow, comparaison au marché, verdict', () => {
  assert.ok(Math.abs(mensualite(200000, 0.036, 20) - 1170.21) < 0.5);
  assert.equal(mensualite(0, 0.03, 20), 0);
  const zone = { prixM2: 17000, loyerM2: 80 };
  const r = analyseAnnonce({ prix: 1360000, surface: 80, loyer: 0, fraisPct: 0.06, chargesAn: 3600, vacanceMois: 1, apport: 400000, taux: 0.045, duree: 20 }, zone);
  assert.equal(r.loyer, 6400, 'loyer estimé = loyer du quartier × surface');
  assert.ok(Math.abs(r.ecartPrix - 0) < 1e-9);
  assert.ok(r.brut > 0.05 && r.net < r.brut);
  assert.ok(r.cashflow < 0 && r.faibles.some((t) => /Effort d’épargne/.test(t)));
  const cheap = analyseAnnonce({ prix: 60000, surface: 50, loyer: 600, fraisPct: 0.08, chargesAn: 600, taxeAn: 700, vacanceMois: 1, apport: 64800, taux: 0.035, duree: 20 });
  assert.equal(cheap.verdict.label, 'Excellente affaire'); assert.equal(cheap.emprunt, 0); assert.ok(cheap.cashflow > 0);
});

test('zones immobilières : données complètes et cohérentes ; classement et budget ; liens d’annonces', () => {
  assert.ok(IMMO.zones.length >= 40 && IMMO.sources.length > 10);
  const src = new Set(IMMO.sources.map((s) => s.id));
  const ids = new Set();
  for (const z of IMMO.zones) {
    assert.ok(!ids.has(z.id), 'id unique ' + z.id); ids.add(z.id);
    assert.ok(['Maroc', 'France'].includes(z.pays) && z.ville && z.zone && z.prixM2 > 0 && z.loyerM2 > 0, z.id);
    assert.equal(z.devise, z.pays === 'Maroc' ? 'MAD' : 'EUR', z.id);
    assert.ok(Math.abs(z.rendementBrut - (z.loyerM2 * 12 / z.prixM2) * 100) < 0.3, `rendement cohérent ${z.id}`);
    assert.ok(z.rendementBrut > 2 && z.rendementBrut < 15, z.id);
    assert.ok(z.sources.every((s) => src.has(s)), 'sources connues ' + z.id);
  }
  assert.ok(IMMO.zones.some((z) => z.ville === 'Casablanca') && IMMO.zones.some((z) => z.ville === 'Marrakech') && IMMO.zones.some((z) => z.ville === 'Paris'));
  const maroc = classerZones(IMMO.zones, { pays: 'Maroc' });
  assert.ok(maroc.every((z) => z.pays === 'Maroc'));
  for (let i = 1; i < maroc.length; i++) assert.ok(maroc[i - 1].scoreZone >= maroc[i].scoreZone);
  const cheap = classerZones(IMMO.zones, { tri: 'prix' });
  assert.ok(cheap[0].prixEur <= cheap[cheap.length - 1].prixEur);
  const small = classerZones(IMMO.zones, { budgetEur: 90000 });
  assert.ok(small.some((z) => z.accessible) && small.some((z) => !z.accessible));
  const l = liensAnnonces(IMMO.zones.find((z) => z.ville === 'Casablanca'));
  assert.ok(l.length === 4 && l.every((x) => x.url.startsWith('https://www.google.com/search?q=site%3A')));
  assert.ok(liensAnnonces(IMMO.zones.find((z) => z.pays === 'France')).some((x) => x.label === 'SeLoger'));
});

test('capacité d’achat : 35 % d’effort, apport ajouté', () => {
  const c = capaciteAchat({ revenusMensuels: 5000, apport: 50000, taux: 0.035, duree: 20 });
  assert.equal(c.mensMax, 1750);
  assert.ok(c.emprunt > 290000 && c.emprunt < 310000);
  assert.equal(c.budget, c.emprunt + 50000);
});

test('IA : requêtes Gemini / Groq / OpenRouter, lecture des réponses, erreurs lisibles, clés', () => {
  const g = buildRequest('gemini', { cle: 'AIzaTEST', prompt: 'Bonjour' });
  assert.match(g.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5-flash:generateContent$/);
  assert.equal(g.init.headers['x-goog-api-key'], 'AIzaTEST');
  assert.ok(!g.url.includes('AIza'), 'la clé n’est jamais dans l’URL');
  const body = JSON.parse(g.init.body); assert.equal(body.contents[0].parts[0].text, 'Bonjour'); assert.ok(body.systemInstruction.parts[0].text.includes('français'));
  const q = buildRequest('groq', { cle: 'gsk_x', prompt: 'Salut' });
  assert.equal(q.url, 'https://api.groq.com/openai/v1/chat/completions'); assert.equal(JSON.parse(q.init.body).model, FOURNISSEURS.groq.modele);
  assert.equal(buildRequest('openrouter', { cle: 'sk-or-x', prompt: 'a', modele: 'x/y:free' }).init.headers.Authorization, 'Bearer sk-or-x');
  assert.throws(() => buildRequest('autre', {}), /Fournisseur inconnu/);
  assert.equal(parseResponse('gemini', 200, { candidates: [{ content: { parts: [{ text: '## Plan' }, { text: '\n- ok' }] } }] }), '## Plan\n- ok');
  assert.equal(parseResponse('groq', 200, { choices: [{ message: { content: ' Réponse ' } }] }), 'Réponse');
  assert.throws(() => parseResponse('gemini', 401, {}), /Clé refusée/);
  assert.throws(() => parseResponse('gemini', 400, { error: { message: 'API key not valid. Please pass a valid API key.' } }), /Clé refusée/);
  assert.throws(() => parseResponse('groq', 429, {}), /Limite gratuite/);
  assert.throws(() => parseResponse('gemini', 200, { candidates: [] }), /Réponse vide/);
  assert.throws(() => parseResponse('gemini', 500, { error: { message: 'boom' } }), /500 : boom/);
  assert.ok(cleValide('gemini', 'AIzaSyA1234567890123456789012345')); assert.ok(!cleValide('gemini', 'gsk_1234567890123456789012345'));
  assert.ok(cleValide('groq', 'gsk_12345678901234567890123')); assert.ok(!cleValide('groq', 'gsk_ 1234567890123456789012'));
  const p = buildPrompt('', { a: 1 }); assert.match(p, /Que dois-je faire de mon argent/); assert.match(p, /"a":1/);
  assert.ok(buildPrompt('x', { big: 'y'.repeat(50000) }).length < 16500, 'contexte tronqué');
});
