import { describe, it, expect } from 'vitest';
import { isMins, signedAmount, contributionToBalance } from '../../src/domain/value-objects/mins.js';
import type { Transaction } from '../../src/domain/entities.js';

describe('FR-01/02 — monnaie en centimes entiers & convention de signe', () => {
  it('isMins refuse les flottants', () => {
    expect(isMins(1234)).toBe(true);
    expect(isMins(0)).toBe(true);
    expect(isMins(-1234)).toBe(true);
    expect(isMins(12.34)).toBe(false);
    expect(isMins('1234')).toBe(false);
    expect(isMins(NaN)).toBe(false);
  });

  it('signedAmount : dépense négative, revenu positif, transfert = grandeur positive', () => {
    expect(signedAmount('expense', 1234)).toBe(-1234);
    expect(signedAmount('income', 1234)).toBe(1234);
    expect(signedAmount('transfer', 1234)).toBe(1234);
  });

  it('signedAmount rejette un montant non positif ou non entier', () => {
    expect(() => signedAmount('expense', 0)).toThrow(RangeError);
    expect(() => signedAmount('expense', -5)).toThrow(RangeError);
    expect(() => signedAmount('expense', 1.5)).toThrow(RangeError);
  });

  it('contributionToBalance : expense/revenu/transfer signés selon le compte (FR-06)', () => {
    const t = (over: Partial<Transaction>): Transaction => ({
      id: '1', accountId: 'A', categoryId: null, transferAccountId: null,
      date: '2026-01-01', amountMins: -100, type: 'expense', note: null, payee: null, source: 'manual',
      cleared: true, reconciled: false, deletedAt: null, createdAt: '', updatedAt: '', ...over,
    });
    expect(contributionToBalance(t({ type: 'expense', amountMins: -100 }), 'A')).toBe(-100);
    expect(contributionToBalance(t({ type: 'income', amountMins: 500 }), 'A')).toBe(500);
    expect(contributionToBalance(t({ type: 'transfer', amountMins: 300, transferAccountId: 'B' }), 'A')).toBe(-300);
    expect(contributionToBalance(t({ type: 'transfer', amountMins: 300, transferAccountId: 'B' }), 'B')).toBe(300);
    expect(contributionToBalance(t({ type: 'transfer', amountMins: 300, transferAccountId: 'B' }), 'C')).toBe(0);
    expect(contributionToBalance(t({ accountId: 'Z' }), 'A')).toBe(0);
  });
});