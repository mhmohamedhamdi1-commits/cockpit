// Rôles des catégories (app/js/roles.js) : rôle par défaut, annotation par code, repli sur le libellé, cohérence avec la fonction SQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRole, annotateRoles, roleOf, isRole, rolesFor, ROLES, ROLE_BY_ID, baseCode, catSlug } from '../app/js/roles.js';

test('rôle par défaut selon le libellé à la création (impôts, placements, loyers…)', () => {
  assert.equal(defaultRole('Perso', 'Dépense', 'La bourse'), 'invest');
  assert.equal(defaultRole('Perso', 'Dépense', ' ecommerce '), 'invest');
  assert.equal(defaultRole('Perso', 'Dépense', 'Impôts'), 'impot');
  assert.equal(defaultRole('Perso', 'Dépense', 'Impôt sur le revenu'), 'impot');
  assert.equal(defaultRole('Perso', 'Dépense', 'Impôts IR'), 'impot');
  assert.equal(defaultRole('Perso', 'Dépense', 'Impossible'), '', 'un mot qui commence par « imp » n\'est pas un impôt');
  assert.equal(defaultRole('Perso', 'Dépense', 'Loyer', 'Logement'), 'logement');
  assert.equal(defaultRole('Perso', 'Dépense', 'Voyages', 'Voyages'), 'exceptionnel');
  assert.equal(defaultRole('Perso', 'Revenu', 'Salaire & primes'), 'rev_travail');
  assert.equal(defaultRole('Immobilier', 'Revenu', 'Loyer'), 'loyer');
  assert.equal(defaultRole('Immobilier', 'Dépense', 'Loyer'), '');
  assert.equal(defaultRole('Immobilier', 'Dépense', 'Eau & électricité'), 'eau_elec');
  assert.equal(defaultRole('Perso', 'Dépense', 'Courses', 'Alimentation'), '');
});

test('annotateRoles : lien par CODE (le libellé peut changer), repli sur le libellé pour une ligne ancienne', () => {
  const data = {
    categories: [{ activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyers perçus', code: 'immo.rev.loyer', role: 'loyer' }, { activite: 'Perso', sens: 'Dépense', categorie: 'Courses', code: 'perso.dep.courses', role: null }],
    tx: [{ activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyer', categorieCode: 'immo.rev.loyer' },        // ancien libellé, bon code
      { activite: 'Immobilier', sens: 'Revenu', categorie: 'Loyers perçus', categorieCode: '' },                  // pas de code : libellé actuel
      { activite: 'Perso', sens: 'Dépense', categorie: 'Courses', categorieCode: 'perso.dep.courses' },
      { activite: 'Perso', sens: 'Dépense', categorie: 'La bourse', categorieCode: '' }],                        // catégorie inconnue : défaut du libellé
    recurring: [], import_lignes: [{ activite: 'Perso', montant: -5, categorie: 'Courses', categorieCode: '' }],
  };
  annotateRoles(data);
  assert.equal(data.tx[0].role, 'loyer'); assert.equal(data.tx[1].role, 'loyer');
  assert.equal(data.tx[2].role, '', 'catégorie sans rôle : chaîne vide, pas de devinette');
  assert.equal(data.tx[3].role, undefined);
  assert.equal(roleOf(data.tx[3]), 'invest', 'catégorie inconnue : rôle par défaut du libellé');
  assert.ok(isRole(data.tx[0], 'loyer') && !isRole(data.tx[2], 'impot'));
  assert.equal(data.import_lignes[0].role, '', 'sens d\'une ligne importée = signe du montant');
  assert.equal(data.categories[1].role, '', 'rôle absent normalisé');
});

test('rôles : liste cohérente, proposée selon activité et sens', () => {
  assert.equal(new Set(ROLES.map((r) => r.id)).size, ROLES.length);
  assert.ok(rolesFor('Immobilier', 'Revenu').some((r) => r.id === 'loyer') && !rolesFor('Immobilier', 'Dépense').some((r) => r.id === 'loyer'));
  assert.ok(rolesFor('Perso', 'Dépense').some((r) => r.id === 'ajustement') && rolesFor('Perso', 'Revenu').some((r) => r.id === 'ajustement'));
  assert.equal(ROLE_BY_ID.impot.activite, 'Perso');
});

test('codes de base : slug identique à la fonction SQL ck_slug', () => {
  assert.equal(catSlug('Eau & électricité'), 'eau_electricite');
  assert.equal(catSlug('Cœur d\'été'), 'coeur_d_ete');
  assert.equal(baseCode('Immobilier', 'Revenu', 'Loyer'), 'immo.rev.loyer');
  assert.equal(baseCode('Perso', 'Dépense', 'Impôts & frais admin'), 'perso.dep.impots_frais_admin');
});
