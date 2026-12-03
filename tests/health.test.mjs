// Santé financière par domaine, règle « l'entreprise n'est jamais additionnée », trésorerie, rappel électricité.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TABLES, fromDb } from '../app/js/schema.js';
import * as core from '../app/js/core.js';
import { buildMockDb } from './mockdata.mjs';

function ctxFrom(db, today = '2026-11-28') {
  const data = {};
  for (const t of TABLES) data[t.key] = (db[t.key] || []).filter((r) => !r.deleted_at).map((r) => fromDb(t, r));
  const ctx = { data, today, immoView: 'mine', ...core.buildIndex(data) };
  return ctx;
}
const db = buildMockDb({ withBackup: false });
const ctx = ctxFrom(db);

test('santé : un score par domaine, global = moyenne des domaines, actions classées par gain', () => {
  const all = core.financialHealth(ctx, { scope: 'Tout', partOf: () => 0.67, projets: ctx.data.projets.filter((p) => p.type === 'Immobilier') });
  assert.ok(all.score >= 0 && all.score <= 100);
  assert.deepEqual(all.domains.map((d) => d.name), ['Perso', 'Immobilier']);
  assert.equal(all.score, Math.round(all.domains.reduce((s, d) => s + d.score, 0) / all.domains.length));
  for (let i = 1; i < all.actions.length; i++) assert.ok(all.actions[i - 1].gain >= all.actions[i].gain);
  assert.ok(all.indicators.every((i) => ['good', 'warn', 'bad'].includes(i.level) && i.label && i.text));
  assert.ok(all.actions.every((a) => a.advice));
  const perso = core.financialHealth(ctx, { scope: 'Perso' });
  assert.deepEqual(perso.domains.map((d) => d.name), ['Perso']);
  assert.ok(perso.indicators.length >= 4 && perso.indicators.every((i) => i.domain === 'Perso'));
  const immo = core.financialHealth(ctx, { scope: 'Immobilier', partOf: () => 0.67, projets: ctx.data.projets.filter((p) => p.type === 'Immobilier') });
  assert.ok(immo.indicators.some((i) => i.id === 'loyers'));
  // entreprise : indicateurs fournis par le module Entreprise
  const ent = core.financialHealth(ctx, { scope: 'Entreprise', entreprise: () => [{ id: 'x', label: 'Test', value: 1, fmt: 'n', level: 'bad', text: 't' }] });
  assert.equal(ent.score, 20); assert.equal(ent.label, 'Fragile');
  // pas de données : pas de score
  assert.equal(core.financialHealth(ctx, { scope: 'Bourse' }).score, null);
  assert.equal(core.financialHealth(ctx, { scope: 'Entreprise' }).score, null);
});

test('santé bourse : concentration, secteurs, frais, devise', () => {
  const pf = core.portfolio([
    { date: '2025-01-01', symbole: 'AAA', nom: 'Titre A', type: 'Action', sens: 'Achat', quantite: 10, prix: 100, frais: 5, devise: 'USD' },
    { date: '2025-01-01', symbole: 'ETF', nom: 'ETF monde', type: 'ETF', sens: 'Achat', quantite: 1, prix: 100, frais: 0, devise: 'EUR' }],
  { AAA: { prix: 150, devise: 'USD' }, ETF: { prix: 110, devise: 'EUR' } }, (d) => (d === 'USD' ? 0.9 : 1));
  const h = core.financialHealth(ctx, { scope: 'Bourse', pf, sectorOf: (p) => (p.type === 'ETF' ? 'ETF / fonds diversifiés' : 'Technologie') });
  const byId = Object.fromEntries(h.indicators.map((i) => [i.id, i]));
  assert.equal(byId.concentration.level, 'bad');       // 1 350 € sur 1 460 € ≈ 92 %
  assert.equal(byId.secteurs.level, 'bad');
  assert.equal(byId.devise.level, 'bad');
  assert.equal(byId.perf.level, 'good');
  assert.ok(byId.frais.value < 0.01 && byId.frais.level === 'good');
});

test('l\'entreprise n\'est jamais additionnée : trésorerie à part, total = perso + immobilier', () => {
  const d2 = buildMockDb({ withBackup: false });
  d2.tx.push({ ...d2.tx[0], id: crypto.randomUUID(), activite: 'Entreprise', projet_id: d2.projets[1].id, sens: 'Revenu', categorie: 'Prestations', montant: 10000, montant_eur: 10000, devise: 'EUR', taux: 1, nature: 'Courant', date: '2026-11-10', periode: '2026-11' });
  const c = ctxFrom(d2);
  const cash = core.cashPosition(c, { partOf: () => 0.67, isMine: () => true });
  assert.equal(cash.entreprises.length, 1); assert.equal(cash.entreprises[0].eur, 10000);
  const perso = c.data.tx.filter((t) => t.activite === 'Perso').reduce((s, t) => s + (t.sens === 'Revenu' ? 1 : -1) * t.montantEur, 0);
  assert.ok(Math.abs(cash.perso.eur - perso) < 0.01, 'le perso n\'inclut pas l\'entreprise');
  assert.ok(Math.abs(cash.totalMineEur - (cash.perso.eur + cash.projets.reduce((s, p) => s + p.mineEur, 0))) < 0.01);
});

test('rappel facture d\'électricité : du 1 au 3, jusqu\'à saisie du paiement, réglable', () => {
  const mk = (today, extra = []) => { const d = buildMockDb({ withBackup: false }); d.tx = d.tx.filter((t) => !(t.categorie === 'Eau & électricité' && t.date.startsWith(today.slice(0, 7)))); d.tx.push(...extra); return ctxFrom(d, today); };
  assert.equal(core.elecDue(mk('2026-11-02')).due, true);
  assert.equal(core.elecDue(mk('2026-11-01')).due, true);
  assert.equal(core.elecDue(mk('2026-11-03')).due, true);
  assert.equal(core.elecDue(mk('2026-11-04')).due, false);
  assert.equal(core.elecDue(mk('2026-11-15')).due, false);
  const paid = mk('2026-12-02', [{ ...buildMockDb({ withBackup: false }).tx.find((t) => t.categorie === 'Eau & électricité'), id: crypto.randomUUID(), date: '2026-12-01', periode: '2026-12' }]);
  assert.equal(core.elecDue(paid).due, false, 'payée : plus de rappel');
  // désactivable
  const c = mk('2026-11-02'); c.P.notif = (k) => k !== 'elec';
  assert.equal(core.elecDue(c).due, false);
  // alerte du tableau de bord
  assert.ok(core.computeAlerts(mk('2026-11-02')).some((a) => a.id === 'elec'));
});

test('cashflow : formule du classeur (Résultat − Projets & Investissement + cashflow précédent − Impôts dès 2023), cumul depuis le 1er mois', () => {
  const t = (date, sens, categorie, v) => ({ date, sens, categorie, montantEur: v });
  const ser = core.cashflowSeries([
    t('2022-01-05', 'Revenu', 'Salaire & primes', 3000), t('2022-01-10', 'Dépense', 'Courses', 500), t('2022-01-20', 'Dépense', 'La bourse', 1000), t('2022-01-25', 'Dépense', 'Impôts', 200),   // 2022 : impôts non déduits (comme l'Excel)
    t('2022-03-05', 'Revenu', 'Salaire & primes', 3000),                                                                                                                                         // février 2022 sans opération : le cashflow est reporté
    t('2023-01-05', 'Revenu', 'Salaire & primes', 3000), t('2023-01-10', 'Dépense', 'Courses', 500), t('2023-01-12', 'Dépense', 'Immobilier', 700), t('2023-01-25', 'Dépense', 'Impôts', 200), t('2023-01-26', 'Dépense', 'Voyages', 100)]);
  const by = Object.fromEntries(ser.map((x) => [x.month, x]));
  assert.equal(by['2022-01'].cashflow, 1500);                       // 3000 − 500 − 1000 (impôts 2022 ignorés)
  assert.equal(by['2022-02'].cashflow, 1500);
  assert.equal(by['2022-03'].cashflow, 4500);
  assert.equal(by['2023-01'].precedent, 4500);
  assert.equal(by['2023-01'].cashflow, 4500 + 3000 - 600 - 700 - 200);   // 6000
  assert.equal(ser.length, 13);
});

test('cashflow calculé : somme des résultats des mois précédents + résultat du mois (formule Excel), disponible en banque à côté, aucune alerte', () => {
  const mk = (releveNov, extra = [], today = '2026-11-28') => {
    const d = buildMockDb({ withBackup: false });
    d.accounts = [{ ...d.accounts[0], nom: 'Courant', dispo: 'Oui' }, { ...d.accounts[0], id: crypto.randomUUID(), nom: 'Caution', dispo: 'Non' }, { ...d.accounts[0], id: crypto.randomUUID(), nom: 'Amal 1', dispo: 'Oui' }];
    const snap = (date, compte, v) => ({ ...d.snapshots[0], id: crypto.randomUUID(), date, compte, solde: v, solde_eur: v, devise: 'EUR' });
    d.snapshots = [snap('2026-09-30', 'Courant', 99999), snap('2026-11-28', 'Courant', releveNov), snap('2026-11-28', 'Caution', 1200), snap('2026-11-28', 'Amal 1', 50000)];
    const base = d.tx.find((x) => x.activite === 'Perso');
    const tx = (date, sens, categorie, m) => ({ ...base, id: crypto.randomUUID(), date, periode: date.slice(0, 7), activite: 'Perso', sens, nature: 'Courant', categorie, montant: m, montant_eur: m, devise: 'EUR', taux: 1, projet_id: null });
    d.tx = [tx('2026-10-05', 'Revenu', 'Salaire & primes', 5000), tx('2026-10-08', 'Dépense', 'Courses', 1000), tx('2026-11-05', 'Revenu', 'Salaire & primes', 3000), tx('2026-11-10', 'Dépense', 'Courses', 800),
      tx('2026-11-12', 'Dépense', 'La bourse', 500), tx('2026-11-15', 'Dépense', 'Impôts', 100), ...extra.map((e) => tx(...e))];
    return ctxFrom(d, today);
  };
  // octobre 4000 ; novembre 4000 + 3000 − 800 − 500 − 100 = 5600
  const ok = core.cashflowCalc(mk(5600));
  assert.equal(ok.status, 'ok'); assert.equal(ok.precedent, 4000); assert.equal(ok.value, 5600); assert.equal(ok.resultatMois, 1600);
  assert.equal(Math.round(ok.revenus), 3000); assert.equal(Math.round(ok.depenses), 800); assert.equal(Math.round(ok.invest), 500); assert.equal(Math.round(ok.impots), 100);
  assert.equal(ok.bank.disponible, 5600, 'seuls les comptes disponibles existants comptent (ni Caution, ni le compte « Amal 1 », ni les anciens relevés)');
  assert.equal(ok.diff, 0);
  // différence : simple calcul, jamais d'alerte
  const bad = core.cashflowCalc(mk(5000));
  assert.equal(bad.diff, -600); assert.equal(bad.value, 5600, 'le cashflow calculé ne dépend pas du relevé');
  assert.ok(!core.computeAlerts(mk(5000)).some((a) => /cart|trésorerie/i.test(a.title)), 'aucune alerte d\'écart');
  // la différence se calcule à la date du relevé : les opérations postérieures n'y entrent pas, mais comptent dans le cashflow du jour
  const later = core.cashflowCalc(mk(5600, [['2026-12-02', 'Dépense', 'Courses', 250]], '2026-12-04'));
  assert.equal(later.value, 5350); assert.equal(later.precedent, 5600); assert.equal(later.calcAtBank, 5600); assert.equal(later.diff, 0); assert.equal(later.after, 1);
  // opérations datées après aujourd'hui (récurrents du mois générés à l'avance) : pas encore comptées
  const fut = core.cashflowCalc(mk(5600, [['2026-11-30', 'Dépense', 'Loyer', 900]]));
  assert.equal(fut.value, 5600); assert.equal(fut.futur.n, 1); assert.equal(fut.futur.net, -900);
  // un mois sans opération garde le cumul
  const jan = core.cashflowCalc(mk(5600, [], '2027-01-10'));
  assert.equal(jan.value, 5600); assert.equal(jan.precedent, 5600); assert.equal(jan.revenus, 0);
  // l'entreprise n'est jamais additionnée
  const ent = mk(5600); ent.data.tx.push({ ...ent.data.tx[0], id: crypto.randomUUID(), activite: 'Entreprise', sens: 'Revenu', date: '2026-11-20', montantEur: 9999 });
  assert.equal(core.cashflowCalc(ent).value, 5600);
  // pas de relevé : le cashflow calculé reste affiché, sans différence
  const sansReleve = mk(5600); sansReleve.data.snapshots = [];
  const nr = core.cashflowCalc(sansReleve); assert.equal(nr.status, 'ok'); assert.equal(nr.bank, null); assert.equal(nr.diff, null);
  const none = buildMockDb({ withBackup: false }); none.tx = none.tx.filter((t) => t.activite !== 'Perso');
  assert.equal(core.cashflowCalc(ctxFrom(none)).status, 'nodata');
});

test('ajustement de trésorerie : une vraie opération (revenu ou dépense) datée du relevé aligne le calcul sur la banque', () => {
  const d = buildMockDb({ withBackup: false });
  d.accounts = [{ ...d.accounts[0], nom: 'Courant', dispo: 'Oui' }];
  d.snapshots = [{ ...d.snapshots[0], id: crypto.randomUUID(), date: '2026-11-28', compte: 'Courant', solde: 2059.06, solde_eur: 2059.06, devise: 'EUR' }];
  const base = d.tx.find((x) => x.activite === 'Perso');
  const T = (date, sens, categorie, m) => ({ ...base, id: crypto.randomUUID(), date, periode: date.slice(0, 7), activite: 'Perso', sens, categorie, montant: m, montant_eur: m, devise: 'EUR', taux: 1, nature: 'Courant', projet_id: null });
  d.tx = [T('2026-11-05', 'Revenu', 'Salaire & primes', 1000)];
  const sans = core.cashflowCalc(ctxFrom(d, '2026-11-28'));
  assert.equal(sans.diff, 1059.06);
  d.tx.push(T('2026-11-28', 'Revenu', core.CASH_AJUST_CAT, 1059.06));
  const avec = core.cashflowCalc(ctxFrom(d, '2026-11-28'));
  assert.equal(avec.value, 2059.06); assert.equal(avec.diff, 0);
  // une dépense oubliée retrouvée ensuite : la différence réapparaît, sans alerte
  d.tx.push(T('2026-11-20', 'Dépense', 'Courses', 300));
  const apres = core.cashflowCalc(ctxFrom(d, '2026-11-29'));
  assert.equal(apres.diff, 300);
  assert.ok(!core.computeAlerts(ctxFrom(d, '2026-11-29')).some((a) => /cart/i.test(a.title)));
});
