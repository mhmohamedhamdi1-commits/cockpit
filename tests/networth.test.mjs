// Patrimoine total = comptes existants (dernier solde) + bourse + immobilier (ma part). Cas réel : anciens comptes supprimés ne comptent plus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TABLES, fromDb } from '../app/js/schema.js';
import * as core from '../app/js/core.js';

// Reproduit l'état de S utilisé par market.js sans navigateur : on importe market.js avec un S simulé
globalThis.window = { supabase: { createClient: () => ({}) }, matchMedia: () => ({ matches: false, addEventListener() {} }), location: {}, addEventListener() {} };
globalThis.document = { addEventListener() {}, documentElement: { dataset: {} }, createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, append() {} }), body: { append() {}, classList: { toggle() {} } } };
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, userAgent: 'node' }, configurable: true });
globalThis.localStorage = { getItem: () => null, setItem() {} };
test('patrimoine : comptes supprimés ignorés, compte portant le nom d\'un projet ignoré, immobilier en capitaux propres', async (t) => {
  let market, state;
  try { state = await import('../app/js/state.js'); market = await import('../app/js/market.js'); } catch (e) { t.skip('modules navigateur non chargeables hors navigateur : ' + e.message.split('\n')[0]); return; }
  const S = state.S;
  S.P = { taux: 0.1 }; S.fx = {}; S.user = { id: 'u' }; S.memberships = []; S.today = '2026-11-28';
  S.data = {
    accounts: [{ nom: 'Compte A', dispo: 'Oui', devise: 'EUR' }, { nom: 'Caution', dispo: 'Non', devise: 'EUR' }, { nom: 'Résidence Test', dispo: 'Non', devise: 'MAD' }],
    snapshots: [
      { date: '2026-11-25', compte: 'Compte A', solde: 100, soldeEur: 100, devise: 'EUR' }, { date: '2026-11-25', compte: 'Investissement Revolut', solde: 59000, soldeEur: 59000, devise: 'EUR' },
      { date: '2026-11-25', compte: 'Résidence Test', solde: 1500000, soldeEur: 150000, devise: 'MAD' },
      { date: '2026-11-28', compte: 'Compte A', solde: 300, soldeEur: 300, devise: 'EUR' }, { date: '2026-11-28', compte: 'Caution', solde: 1200, soldeEur: 1200, devise: 'EUR' }],
    projets: [{ id: 'p1', nom: 'Résidence Test', type: 'Immobilier', part: 0.5, meta: {} }],
    tx: [{ activite: 'Immobilier', projetId: 'p1', nature: 'Investissement', sens: 'Dépense', montant: 10000, devise: 'MAD', montantEur: 1000 }, { activite: 'Immobilier', projetId: 'p1', nature: 'Financement', categorie: 'Prêt reçu', sens: 'Revenu', montant: 2000, devise: 'MAD', montantEur: 200 },
      { activite: 'Immobilier', projetId: 'p1', nature: 'Courant', categorie: 'Loyer', sens: 'Revenu', montant: 500, devise: 'MAD', montantEur: 50 }],
    ordres: [],
  };
  const nw = market.netWorthParts();
  assert.equal(nw.liquide, 300, 'compte A : dernier solde ; l\'ancien « Investissement Revolut » (compte supprimé) ne compte plus');
  assert.equal(nw.bloque, 1200);
  assert.equal(nw.comptes, 1500, 'le compte « Résidence Test » (nom du projet) n\'est pas compté deux fois');
  // immo : coût 10 000 MAD − dette 2 000 + trésorerie (2 000 + 500 − 10 000 = −7 500) = 500 MAD de capitaux propres ; × 0,5 × 0,1
  assert.equal(Math.round(nw.immo * 100) / 100, 25);
  assert.equal(nw.global, 1500 + 0 + nw.immo);
  assert.equal(market.comptesAt('2026-11-25'), 100, 'au 25/11 : seul Compte A existe encore');
});
