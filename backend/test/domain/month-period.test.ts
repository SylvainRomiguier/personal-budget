import { describe, it, expect } from 'vitest';
import { MonthPeriod, InvalidMonthError } from '../../src/domain/value-objects/month-period.js';

describe('MonthPeriod — mois civil', () => {
  it('parse un mois valide', () => {
    const p = MonthPeriod.parse('2026-12');
    expect(p.key).toBe('2026-12');
    expect(p.year).toBe(2026);
    expect(p.month).toBe(12);
  });

  it('refuse les formats invalides', () => {
    for (const bad of ['2026-13', '2026-00', '2026-1', 'abc', '', '2026/12', '2026-12-01']) {
      expect(() => MonthPeriod.parse(bad), bad).toThrow(InvalidMonthError);
    }
  });

  it('fromDate extrait le mois d une date ISO', () => {
    expect(MonthPeriod.fromDate('2026-02-15').key).toBe('2026-02');
  });

  it('firstDay/lastDay avec février bissextile', () => {
    expect(MonthPeriod.parse('2024-02').lastDay()).toBe('2024-02-29');
    expect(MonthPeriod.parse('2026-02').lastDay()).toBe('2026-02-28');
    expect(MonthPeriod.parse('2026-12').lastDay()).toBe('2026-12-31');
    expect(MonthPeriod.parse('2026-04').lastDay()).toBe('2026-04-30');
  });

  it('contains : bornes inclusives (FR : frontière de mois)', () => {
    const p = MonthPeriod.parse('2026-01');
    expect(p.contains('2026-01-01')).toBe(true);
    expect(p.contains('2026-01-31')).toBe(true);
    expect(p.contains('2025-12-31')).toBe(false);
    expect(p.contains('2026-02-01')).toBe(false);
  });
});