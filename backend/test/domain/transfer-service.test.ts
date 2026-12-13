import { describe, it, expect } from 'vitest';
import { assertValidTransfer, SAME_ACCOUNT_TRANSFER } from '../../src/domain/services/transfer-service.js';
import { BusinessRuleError } from '../../src/domain/errors.js';

describe('TransferService — FR-12', () => {
  it('accepte un transfert entre deux comptes différents', () => {
    expect(() => assertValidTransfer('A', 'B')).not.toThrow();
  });

  it('refuse un transfert vers le même compte (422 same_account_transfer)', () => {
    expect(() => assertValidTransfer('A', 'A')).toThrow(BusinessRuleError);
    try {
      assertValidTransfer('A', 'A');
    } catch (e) {
      expect((e as BusinessRuleError).code).toBe(SAME_ACCOUNT_TRANSFER);
    }
  });
});