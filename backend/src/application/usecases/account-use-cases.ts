/**
 * Cas d'usage — comptes (UC-01, UC-10).
 * Dépend uniquement des ports (D) ; aucune IO ici.
 */
import { randomUUID } from 'node:crypto';
import type { Account } from '../../domain/entities.js';
import { InvalidInputError, NotFoundError } from '../../domain/errors.js';
import type { Mins } from '../../domain/value-objects/mins.js';
import type { AccountRepository } from '../ports/out.js';
import type { AccountUseCases, CreateAccountInput } from '../ports/in.js';

function requireName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new InvalidInputError('Le nom du compte est requis');
  return trimmed;
}

/** bank_id : texte libre optionnel — '' / blanc → null ; sinon la valeur trimée. */
function normalizeBankId(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
}

export class AccountUseCasesImpl implements AccountUseCases {
  constructor(private readonly accounts: AccountRepository) {}

  createAccount(input: CreateAccountInput): Account {
    const account: Account = {
      id: randomUUID(),
      name: requireName(input.name),
      openingBalanceMins: input.openingBalanceMins ?? 0,
      position: this.nextPosition(),
      onBudget: true,
      bankId: normalizeBankId(input.bankId),
      closedAt: null,
    };
    this.accounts.insert(account);
    return account;
  }

  renameAccount(id: string, name: string): Account {
    return this.updateAccount(id, { name });
  }

  updateAccount(id: string, patch: { name?: string; openingBalanceMins?: Mins; onBudget?: boolean; bankId?: string | null }): Account {
    const existing = this.accounts.findById(id);
    if (!existing) throw new NotFoundError('Compte', id);
    const cleanPatch: { name?: string; openingBalanceMins?: Mins; onBudget?: boolean; bankId?: string | null } = {};
    if (patch.name !== undefined) cleanPatch.name = requireName(patch.name);
    if (patch.openingBalanceMins !== undefined) cleanPatch.openingBalanceMins = patch.openingBalanceMins;
    if (patch.onBudget !== undefined) cleanPatch.onBudget = patch.onBudget;
    if (patch.bankId !== undefined) cleanPatch.bankId = normalizeBankId(patch.bankId);
    if (Object.keys(cleanPatch).length > 0) this.accounts.update(id, cleanPatch);
    return this.accounts.findById(id)!;
  }

  closeAccount(id: string): void {
    const existing = this.accounts.findById(id);
    if (!existing) throw new NotFoundError('Compte', id);
    // Idempotent : clôturer plusieurs fois est sans effet supplémentaire (204).
    this.accounts.close(id, new Date().toISOString());
  }

  listAccounts(opts: { includeClosed?: boolean }): Account[] {
    return this.accounts.list(opts);
  }

  private nextPosition(): number {
    const positions = this.accounts.list({ includeClosed: true }).map((a) => a.position);
    return positions.length === 0 ? 0 : Math.max(...positions) + 1;
  }
}