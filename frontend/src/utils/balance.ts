/** Calcul de solde côté frontend (agrégation locale — hypothèse A4). */
import type { Account, Transaction } from '../api/types.js';

/** Solde = solde initial + Σ contributions signées (miroir de FR-06). */
export function accountBalanceMins(
  account: Pick<Account, 'id' | 'opening_balance_mins'>,
  transactions: readonly Transaction[],
): number {
  let balance = account.opening_balance_mins;
  for (const t of transactions) {
    if (t.type === 'transfer') {
      if (t.account_id === account.id) balance -= t.amount_mins;
      else if (t.transfer_account_id === account.id) balance += t.amount_mins;
    } else if (t.account_id === account.id) {
      balance += t.amount_mins;
    }
  }
  return balance;
}