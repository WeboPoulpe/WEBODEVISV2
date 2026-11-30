import { describe, expect, it } from 'vitest';
import { DEFAULT_LIST_PREFS, quoteYear, recallListPrefs, rememberListPrefs, sanitizeListPrefs } from './quoteListPrefs';
import { quoteStatusLabel, sanitizeStatusLabels } from './quoteStatus';

describe('sanitizeListPrefs', () => {
  it('garde des réglages valides', () => {
    const p = { scope: 'confirmes', status: 'valide', sort: 'event', view: 'pipeline', folder: 'abc', year: '2027' };
    expect(sanitizeListPrefs(p)).toEqual(p);
  });
  it('remplace les valeurs inconnues par celles par défaut', () => {
    expect(sanitizeListPrefs({ scope: 'x', sort: 1, view: 'grille', year: '27', folder: '' })).toEqual(DEFAULT_LIST_PREFS);
    expect(sanitizeListPrefs(null)).toEqual(DEFAULT_LIST_PREFS);
  });
});

describe('quoteYear', () => {
  it('prend l’année de la date d’événement', () => {
    expect(quoteYear('2028-06-14')).toBe('2028');
    expect(quoteYear(null)).toBe('sans');
  });
});

describe('recallListPrefs', () => {
  it('préfère les réglages enregistrés pendant la session, pour le même compte', () => {
    rememberListPrefs('u1', { ...DEFAULT_LIST_PREFS, year: '2027' });
    expect(recallListPrefs('u1', { year: '2028' }).year).toBe('2027');
    expect(recallListPrefs('u2', { year: '2028' }).year).toBe('2028');
  });
});

describe('noms de statuts', () => {
  it('garde seulement les statuts connus renommés', () => {
    expect(sanitizeStatusLabels({ devis_a_faire: '  À  chiffrer ', inconnu: 'x', paye: '', valide: 'Validé' }))
      .toEqual({ devis_a_faire: 'À chiffrer' });
  });
  it('affiche le nom choisi, sinon celui d’origine', () => {
    const custom = { devis_envoye: 'Envoyé au client' };
    expect(quoteStatusLabel('devis_envoye', custom)).toBe('Envoyé au client');
    expect(quoteStatusLabel('paye', custom)).toBe('Payé');
  });
});
