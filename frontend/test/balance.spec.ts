import { describe, it, expect } from 'vitest';
import { accountBalanceMins } from '../src/utils/balance.js';
import type { Transaction } from '../src/api/types.js';

function tx(over: Partial<Transaction>): Transaction {
  return {
    id: '1', account_id: 'A', category_id: null, transfer_account_id: null,
    date: '2026-03-01', amount_mins: 0, type: 'expense', note: null, payee: null,
    cleared: true, created_at: '', updated_at: '', ...over,
  };
}

describe('accountBalanceMins — solde compte (miroir FR-06)', () => {
  const account = { id: 'A', opening_balance_mins: 10000 };

  it('solde initial + dépenses + revenus', () => {
    expect(accountBalanceMins(account, [
      tx({ type: 'expense', amount_mins: -2500 }),
      tx({ type: 'income', amount_mins: 5000 }),
    ])).toBe(12500);
  });

  it('transfert : débit si compte source, crédit si compte cible', () => {
    const t = tx({ type: 'transfer', amount_mins: 3000, account_id: 'A', transfer_account_id: 'B' });
    expect(accountBalanceMins({ id: 'A', opening_balance_mins: 0 }, [t])).toBe(-3000);
    expect(accountBalanceMins({ id: 'B', opening_balance_mins: 0 }, [t])).toBe(3000);
    expect(accountBalanceMins({ id: 'C', opening_balance_mins: 0 }, [t])).toBe(0);
  });
});