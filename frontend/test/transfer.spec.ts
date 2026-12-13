import { describe, it, expect } from 'vitest';
import { applyTransfer, totalAllocated, type Allocations } from '../src/utils/transfer.js';

describe('applyTransfer — déplacement entre enveloppes (FR-16)', () => {
  const initial: Allocations = { cat1: 40000, cat2: 10000 };

  it('préserve le total alloué du mois (invariant)', () => {
    const before = totalAllocated(initial);
    const after = applyTransfer(initial, 'cat1', 'cat2', 15000);
    expect(after).toEqual({ cat1: 25000, cat2: 25000 });
    expect(totalAllocated(after)).toBe(before);
  });

  it('accepte un montant qui rend la source négative (pas de blocage)', () => {
    const after = applyTransfer(initial, 'cat1', 'cat2', 50000);
    expect(after.cat1).toBe(-10000);
    expect(totalAllocated(after)).toBe(totalAllocated(initial));
  });

  it('crée l enveloppe cible si absente', () => {
    const after = applyTransfer(initial, 'cat1', 'cat3', 5000);
    expect(after.cat3).toBe(5000);
    expect(after.cat1).toBe(35000);
  });

  it('refuse source = cible et montants invalides', () => {
    expect(() => applyTransfer(initial, 'cat1', 'cat1', 100)).toThrow();
    expect(() => applyTransfer(initial, 'cat1', 'cat2', 0)).toThrow();
    expect(() => applyTransfer(initial, 'cat1', 'cat2', -100)).toThrow();
    expect(() => applyTransfer(initial, 'cat1', 'cat2', 10.5)).toThrow();
  });
});