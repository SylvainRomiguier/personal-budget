/**
 * Tests unitaires du moteur d'appariement relevé bancaire (domain/services/transaction-matcher).
 * Couvre : 0/1/>1 candidats, tolérance de date, montant strict, départage par libellé,
 * ex-æquo ambigu, contribution des transferts, périmètre compte, exclusion soft-supprimée.
 */
import { describe, it, expect } from 'vitest';
import {
  matchBankLines,
  labelSimilarity,
  DATE_TOLERANCE_DAYS,
  type BankLineInput,
} from '../../src/domain/services/transaction-matcher.js';
import type { Transaction } from '../../src/domain/entities.js';

let seq = 0;
function tx(over: Partial<Transaction> = {}): Transaction {
  const base: Transaction = {
    id: `tx-${++seq}`,
    accountId: 'acc1',
    categoryId: null,
    transferAccountId: null,
    date: '2026-12-16',
    amountMins: -1000,
    type: 'expense',
    note: null,
    payee: null,
    source: 'manual',
    cleared: true,
    reconciled: false,
    deletedAt: null,
    createdAt: '',
    updatedAt: '',
  };
  return { ...base, ...over };
}
function line(over: Partial<BankLineInput> = {}): BankLineInput {
  return { date: '2026-12-16', amountMins: -1000, label: 'X', ...over };
}

describe('matchBankLines — nombre de candidats', () => {
  it('0 candidat (montant différent) → unmatched', () => {
    const existing = [tx({ id: 'e1', amountMins: -5000 })];
    const { matches, summary } = matchBankLines([line()], existing, 'acc1');
    expect(matches).toEqual([{ index: 0, status: 'unmatched' }]);
    expect(summary).toEqual({ matched: 0, ambiguous: 0, unmatched: 1 });
  });

  it('1 candidat (montant + date) → matched', () => {
    const existing = [tx({ id: 'e1', amountMins: -1000, date: '2026-12-16' })];
    const { matches, summary } = matchBankLines([line()], existing, 'acc1');
    expect(matches[0]).toEqual({ index: 0, status: 'matched', transactionId: 'e1' });
    expect(summary.matched).toBe(1);
  });

  it('>1 candidats départagés par le libellé → matched sur le meilleur', () => {
    const existing = [
      tx({ id: 'e1', amountMins: -1000, date: '2026-12-16', payee: 'Swile' }),
      tx({ id: 'e2', amountMins: -1000, date: '2026-12-16', payee: 'Intermarché' }),
    ];
    const { matches } = matchBankLines([line({ label: 'CB Swile 15/12' })], existing, 'acc1');
    expect(matches[0]!.status).toBe('matched');
    expect(matches[0]!.transactionId).toBe('e1');
  });

  it('>1 candidats à ex-æquo de libellé → ambiguous (non apparié auto)', () => {
    const existing = [
      tx({ id: 'e1', amountMins: -1000, date: '2026-12-16', payee: 'Swile' }),
      tx({ id: 'e2', amountMins: -1000, date: '2026-12-16', payee: 'Swile' }),
    ];
    const { matches, summary } = matchBankLines([line({ label: 'Swile' })], existing, 'acc1');
    expect(matches[0]!.status).toBe('ambiguous');
    expect([...(matches[0]!.candidateIds ?? [])].sort()).toEqual(['e1', 'e2']);
    expect(summary.ambiguous).toBe(1);
  });

  it('traite chaque ligne indépendamment (index aligné)', () => {
    const existing = [tx({ id: 'e1', amountMins: -1000, date: '2026-12-16' })];
    const lines = [
      line(), // -1000 → matched e1
      line({ amountMins: -7777 }), // absent → unmatched
      line(), // -1000 → matched e1
    ];
    const { matches, summary } = matchBankLines(lines, existing, 'acc1');
    expect(matches.map((m) => m.status)).toEqual(['matched', 'unmatched', 'matched']);
    expect(matches.map((m) => m.index)).toEqual([0, 1, 2]);
    expect(summary).toEqual({ matched: 2, ambiguous: 0, unmatched: 1 });
  });
});

describe('matchBankLines — montant strict & tolérance de date', () => {
  it('le montant doit être strictement égal (1 centime d\'écart → unmatched)', () => {
    const existing = [tx({ id: 'e1', amountMins: -1001 })];
    expect(matchBankLines([line({ amountMins: -1000 })], existing, 'acc1').matches[0]!.status).toBe('unmatched');
  });

  it(`|Δdate| ≤ ${DATE_TOLERANCE_DAYS} apparie, au-delà non`, () => {
    const l = line({ date: '2026-12-16', amountMins: -1000 });
    expect(matchBankLines([l], [tx({ id: 'e1', amountMins: -1000, date: '2026-12-13' })], 'acc1').matches[0]!.status).toBe('matched'); // 3 j
    expect(matchBankLines([l], [tx({ id: 'e1', amountMins: -1000, date: '2026-12-19' })], 'acc1').matches[0]!.status).toBe('matched'); // 3 j (sens inverse)
    expect(matchBankLines([l], [tx({ id: 'e2', amountMins: -1000, date: '2026-12-12' })], 'acc1').matches[0]!.status).toBe('unmatched'); // 4 j
  });

  it('ignore une transaction soft-supprimée', () => {
    const existing = [tx({ id: 'e1', amountMins: -1000, deletedAt: '2026-12-17T00:00:00.000Z' })];
    expect(matchBankLines([line()], existing, 'acc1').matches[0]!.status).toBe('unmatched');
  });
});

describe('matchBankLines — contribution & périmètre compte', () => {
  it('transfert : contribution signée selon le compte (sortie acc1 = -amount)', () => {
    const existing = [
      tx({ id: 'e1', type: 'transfer', amountMins: 1000, accountId: 'acc1', transferAccountId: 'acc2', date: '2026-12-16' }),
    ];
    const l = line({ amountMins: -1000 });
    expect(matchBankLines([l], existing, 'acc1').matches[0]!.status).toBe('matched'); // contribution acc1 = -1000
    expect(matchBankLines([l], existing, 'acc2').matches[0]!.status).toBe('unmatched'); // contribution acc2 = +1000 ≠ -1000
  });

  it('revenu : ligne positive matche la transaction positive', () => {
    const existing = [tx({ id: 'e1', type: 'income', amountMins: 500000, date: '2026-12-16' })];
    expect(matchBankLines([line({ amountMins: 500000 })], existing, 'acc1').matches[0]!.status).toBe('matched');
  });

  it('transaction d\'un autre compte n\'est jamais candidate', () => {
    const existing = [tx({ id: 'e1', amountMins: -1000, accountId: 'acc2' })];
    expect(matchBankLines([line()], existing, 'acc1').matches[0]!.status).toBe('unmatched');
  });
});

describe('labelSimilarity', () => {
  it('identiques (insensible à la casse) → 1', () => {
    expect(labelSimilarity('Swile', 'swile')).toBe(1);
    expect(labelSimilarity('CB  Swile 15/12/26', 'cb swile 15 12 26')).toBe(1);
  });
  it('l\'un des libellés vide → 0', () => {
    expect(labelSimilarity('', 'x')).toBe(0);
    expect(labelSimilarity('x', '   ')).toBe(0);
  });
  it('chevauchement de tokens → coefficient d\'inclusion', () => {
    expect(labelSimilarity('cb swile 15 12', 'swile')).toBe(1); // {swile} ⊂ {...}
    expect(labelSimilarity('paypal', 'intermarche')).toBe(0);
    expect(labelSimilarity('virement paypal bouygues', 'paypal bouygues free')).toBe(2 / 3);
  });
});