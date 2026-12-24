/**
 * SPEC F1 — utilitaire fuzzy maison : sous-séquence dans l'ordre,
 * insensible à la casse et aux accents, œ → oe, ordre d'origine conservé.
 */
import { describe, it, expect } from 'vitest';
import { normalize, fuzzyMatch, fuzzyFilter } from '../src/utils/fuzzy.js';

describe('normalize — casse, accents, œ (AC-F1.1)', () => {
  it('passe en minuscules et supprime les diacritiques', () => {
    expect(normalize('Dépêces')).toBe('depeces');
    expect(normalize('ÉPICES')).toBe('epices');
    expect(normalize('ÀÂÇœÊ')).toBe('aacoee'); // œ → oe ajoute un caractère
  });

  it('mappe explicitement œ → oe (la NFD ne le décompose pas)', () => {
    expect(normalize('cœur')).toBe('coeur');
    expect(normalize('Œillet')).toBe('oeillet');
  });
});

describe('fuzzyMatch — sous-séquence dans l\'ordre (AC-F1.2)', () => {
  it('matche une sous-séquence non contiguë', () => {
    expect(fuzzyMatch('crfr', 'Carrefour')).toBe(true);
    expect(fuzzyMatch('crs', 'Courses')).toBe(true); // c(0), r(3), s(4)
    expect(fuzzyMatch('abc', 'axbyc')).toBe(true);
  });

  it("refuse quand l'ordre des caractères est violé", () => {
    expect(fuzzyMatch('ba', 'abc')).toBe(false); // « a » après « b » : introuvable
    expect(fuzzyMatch('ab', 'abc')).toBe(true);  // même texte, ordre de query conforme
    expect(fuzzyMatch('abc', 'acbx')).toBe(false); // « c » introuvable après « b »
  });

  it('est insensible à la casse et aux accents', () => {
    expect(fuzzyMatch('CRFR', 'Carrefour')).toBe(true);
    expect(fuzzyMatch('depns', 'Dépenses')).toBe(true);
    expect(fuzzyMatch('coeur', 'Cœur')).toBe(true);
    expect(fuzzyMatch('cUR', 'courses')).toBe(true);
  });

  it('query vide ou blanche → tout correspond', () => {
    expect(fuzzyMatch('', 'Courses')).toBe(true);
    expect(fuzzyMatch('   ', 'Courses')).toBe(true);
  });

  it('query plus longue que le texte → pas de match', () => {
    expect(fuzzyMatch('carrefourx', 'Carrefour')).toBe(false);
  });
});

describe('fuzzyFilter — filtrage d\'une liste, ordre conservé (AC-F1.3)', () => {
  const items = [
    { id: 'c1', label: 'Courses' },
    { id: 'c2', label: 'Carburant' },
    { id: 'c3', label: 'Loyer' },
    { id: 'c4', label: 'Loisirs' },
  ];
  const labelOf = (i: { label: string }) => i.label;

  it('query vide → copie complète dans l\'ordre d\'origine', () => {
    expect(fuzzyFilter(items, '', labelOf)).toEqual(items);
    expect(fuzzyFilter(items, '   ', labelOf)).toEqual(items);
  });

  it('filtre par sous-séquence en conservant l\'ordre d\'origine', () => {
    const result = fuzzyFilter(items, 'cr', labelOf);
    expect(result.map((i) => i.id)).toEqual(['c1', 'c2']); // Courses, Carburant — ordre d'origine
  });

  it('aucune correspondance → liste vide', () => {
    expect(fuzzyFilter(items, 'zzz', labelOf)).toEqual([]);
  });

  it('ne mute pas la liste d\'origine', () => {
    const source = [...items];
    fuzzyFilter(items, 'cr', labelOf);
    expect(items).toEqual(source);
  });
});