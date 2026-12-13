/**
 * Service domaine : règles des transferts (pur).
 * FR-12 : un transfert débite un compte et crédite un autre — jamais le même.
 */
import { BusinessRuleError } from '../errors.js';

export const SAME_ACCOUNT_TRANSFER = 'same_account_transfer';

export function assertValidTransfer(sourceAccountId: string, targetAccountId: string): void {
  if (sourceAccountId === targetAccountId) {
    throw new BusinessRuleError(
      SAME_ACCOUNT_TRANSFER,
      'Un transfert doit relier deux comptes différents',
    );
  }
}