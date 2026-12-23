import { describe, it, expect } from 'vitest';
import { formatMins, formatMinsDash, parseAmountInput } from '../src/utils/money.js';

describe('formatMins — formatage monétaire entier (FR-01)', () => {
  const norm = (s: string) => s.replace(/[\u202f\u00a0\u2009 ]/g, ' ');

  it('formate des centimes en euros français', () => {
    expect(norm(formatMins(0))).toBe('0,00 €');
    expect(norm(formatMins(5))).toBe('0,05 €');
    expect(norm(formatMins(1234))).toBe('12,34 €');
    expect(norm(formatMins(-1234))).toBe('-12,34 €');
    expect(norm(formatMins(100000))).toBe('1 000,00 €');
    expect(norm(formatMins(123456789))).toBe('1 234 567,89 €');
  });

  it('refuse les non-entiers (aucun flottant)', () => {
    expect(() => formatMins(12.34)).toThrow(TypeError);
    expect(() => formatMins(NaN)).toThrow(TypeError);
  });
});

describe('formatMinsDash — zéro affiché « - » (UX-B5, lisibilité de la grille)', () => {
  const norm = (s: string) => s.replace(/[\u202f\u00a0\u2009 ]/g, ' ');

  it('affiche « - » pour un montant nul', () => {
    expect(formatMinsDash(0)).toBe('-');
    expect(formatMinsDash(-0)).toBe('-');
  });

  it('identique à formatMins pour les valeurs non nulles', () => {
    expect(norm(formatMinsDash(5))).toBe(norm(formatMins(5)));
    expect(norm(formatMinsDash(1234))).toBe(norm(formatMins(1234)));
    expect(norm(formatMinsDash(-1234))).toBe(norm(formatMins(-1234)));
    expect(norm(formatMinsDash(100000))).toBe(norm(formatMins(100000)));
  });

  it('refuse les non-entiers (aucun flottant, comme formatMins)', () => {
    expect(() => formatMinsDash(12.34)).toThrow(TypeError);
    expect(() => formatMinsDash(NaN)).toThrow(TypeError);
  });
});

describe('parseAmountInput — saisie utilisateur → centimes entiers', () => {
  it('analyse les formats accepted sans flottant', () => {
    expect(parseAmountInput('12')).toBe(1200);
    expect(parseAmountInput('12,34')).toBe(1234);
    expect(parseAmountInput('12.34')).toBe(1234);
    expect(parseAmountInput('12,3')).toBe(1230);
    expect(parseAmountInput('  12,34  ')).toBe(1234);
    expect(parseAmountInput('-12,34')).toBe(-1234);
    expect(parseAmountInput('0')).toBe(0);
  });

  it('rejette les saisies invalides', () => {
    expect(parseAmountInput('')).toBeNull();
    expect(parseAmountInput('abc')).toBeNull();
    expect(parseAmountInput('12,345')).toBeNull();
    expect(parseAmountInput('1.2.3')).toBeNull();
    expect(parseAmountInput('12€')).toBeNull();
  });
});