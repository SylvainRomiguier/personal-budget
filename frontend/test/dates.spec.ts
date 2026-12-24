import { describe, it, expect } from 'vitest';
import { shiftMonth, monthLabel, axisMonthLabel, lastDayOfMonth, currentMonthKey, currentDateKey } from '../src/utils/dates.js';

describe('shiftMonth — navigation mois civil', () => {
  it('avance et recule correctement, y compris aux bornes d\'année', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-03', 12)).toBe('2027-03');
    expect(shiftMonth('2026-03', -12)).toBe('2025-03');
    expect(shiftMonth('2026-03', 0)).toBe('2026-03');
  });

  it('refuse un mois invalide', () => {
    expect(() => shiftMonth('pas-un-mois', 1)).toThrow();
  });
});

describe('monthLabel — libellé français', () => {
  it('formate un mois en français', () => {
    expect(monthLabel('2026-12')).toBe('décembre 2026');
    expect(monthLabel('2026-01')).toBe('janvier 2026');
  });
});

describe('axisMonthLabel — libellé d\'axe façon YNAB4', () => {
  it('formate « déc. \'24 »', () => {
    expect(axisMonthLabel('2024-12')).toBe('déc. \'24');
    expect(axisMonthLabel('2026-01')).toBe('janv. \'26');
  });
});

describe('lastDayOfMonth', () => {
  it('gère février bissextile', () => {
    expect(lastDayOfMonth('2024-02')).toBe('2024-02-29');
    expect(lastDayOfMonth('2026-02')).toBe('2026-02-28');
    expect(lastDayOfMonth('2026-12')).toBe('2026-12-31');
    expect(lastDayOfMonth('2026-04')).toBe('2026-04-30');
  });
});

describe('currentMonthKey / currentDateKey', () => {
  it('dérive d une date donnée', () => {
    expect(currentMonthKey(new Date(2026, 11, 13))).toBe('2026-12');
    expect(currentDateKey(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});