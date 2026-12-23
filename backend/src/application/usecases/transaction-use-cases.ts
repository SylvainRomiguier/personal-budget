/**
 * Cas d'usage — transactions (UC-04, UC-05, UC-06, UC-11, UC-12).
 * Applique la convention de signe (FR-02) et les règles métier par type.
 *
 * Erreurs levées (mappées en HTTP par presentation/) :
 *  - InvalidInputError  → 400 validation (format : date, montant, compte vide)
 *  - BusinessRuleError  → 422 business_rule (règles : dépense sans enveloppe,
 *                         transfert même compte, référence inconnue)
 *  - NotFoundError       → 404 (transaction inconnue sur PATCH/DELETE)
 */
import { randomUUID } from 'node:crypto';
import type { Transaction } from '../../domain/entities.js';
import { BusinessRuleError, InvalidInputError, NotFoundError } from '../../domain/errors.js';
import { isMins, signedAmount, type Mins } from '../../domain/value-objects/mins.js';
import { assertValidTransfer } from '../../domain/services/transfer-service.js';
import type { AccountRepository, CategoryRepository, TransactionFilter, TransactionRepository } from '../ports/out.js';
import type { CreateTransactionInput, TransactionUseCases, UpdateTransactionInput } from '../ports/in.js';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Valide une date ISO YYYY-MM-DD réellement calendaire (ex. rejette 2026-02-30). */
function assertValidDate(date: string): void {
  const m = ISO_DATE_RE.exec(date);
  if (!m) throw new InvalidInputError(`Date invalide : « ${date} » (format attendu YYYY-MM-DD)`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) throw new InvalidInputError(`Date invalide : « ${date} »`);
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > maxDay) throw new InvalidInputError(`Date invalide : « ${date} »`);
}

export const UNKNOWN_ACCOUNT = 'unknown_account';
export const UNKNOWN_CATEGORY = 'unknown_category';
export const EXPENSE_WITHOUT_CATEGORY = 'expense_without_category';
export const TRANSFER_TARGET_REQUIRED = 'transfer_target_required';
export const MERGE_INVALID = 'merge_invalid';

export class TransactionUseCasesImpl implements TransactionUseCases {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly categories: CategoryRepository,
    private readonly accounts: AccountRepository,
    private readonly runInTransaction: <T>(fn: () => T) => T,
  ) {}

  /**
   * Fusion manuelle (SPEC §6.7) : combine une transaction saisie à la main (keep, qui garde
   * son enveloppe) et une ligne bancaire (merge, soft-deletée). Date/montant suivent le fichier
   * (banque, décision Q2) ; payee/note complétés si vides ; keep devient réglée (cleared=1).
   * Toute autre combinaison (comptes différents, deux manual, deux bank) → 422.
   */
  mergeTransactions(keepId: string, mergeId: string): Transaction {
    const keep = this.transactions.findById(keepId);
    const merge = this.transactions.findById(mergeId);
    if (!keep || keep.deletedAt !== null) throw new NotFoundError('Transaction', keepId);
    if (!merge || merge.deletedAt !== null) throw new NotFoundError('Transaction', mergeId);
    if (keep.accountId !== merge.accountId) {
      throw new BusinessRuleError(MERGE_INVALID, 'La fusion exige deux transactions du même compte');
    }
    if (!(keep.source === 'manual' && merge.source === 'bank')) {
      throw new BusinessRuleError(MERGE_INVALID, 'La fusion exige exactement une transaction manuelle (à conserver) et une transaction bancaire (à fusionner)');
    }
    const now = new Date().toISOString();
    this.runInTransaction(() => {
      // keep garde son enveloppe ; date/montant ← fichier (banque) ; payee/note vides complétés ; cleared=1.
      const payee = keep.payee?.trim() ? keep.payee : merge.payee;
      const note = keep.note?.trim() ? keep.note : merge.note;
      this.transactions.update(keepId, { date: merge.date, amountMins: merge.amountMins, cleared: true, payee, note });
      this.transactions.softDelete(mergeId, now);
    });
    return this.transactions.findById(keepId)!;
  }

  createTransaction(input: CreateTransactionInput): Transaction {
    const now = new Date().toISOString();
    const draft: Transaction = {
      id: randomUUID(),
      accountId: '',
      categoryId: null,
      transferAccountId: null,
      date: '',
      amountMins: 0,
      type: input.type,
      note: input.note ?? null,
      payee: null,
      // Origine : 'manual' par défaut (saisie utilisateur) ; l'import d'un relevé bancaire passe 'bank'.
      source: input.source ?? 'manual',
      // Une transaction créée à la main est non réglée par défaut (règle utilisateur).
      // L'import d'un fichier de rapprochement passe explicitement cleared: true.
      cleared: input.cleared ?? false,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.applyAndValidate(draft, input);
    this.ensureReferencesExist(draft);
    this.transactions.insert(draft);
    return draft;
  }

  updateTransaction(id: string, patch: UpdateTransactionInput): Transaction {
    const existing = this.transactions.findById(id);
    if (!existing) throw new NotFoundError('Transaction', id);
    const merged: Transaction = { ...existing };
    this.applyAndValidate(merged, patch);
    this.ensureReferencesExist(merged);
    // Règle « enveloppe ⇒ réglée » (SPEC §6.5) : attribuer une enveloppe à une
    // transaction bancaire d'abord non catégorisée (category_id NULL → non null) la règle
    // (cleared = 1). Uniquement pour source='bank' ; le comportement manuel est inchangé.
    if (existing.source === 'bank' && existing.categoryId === null && merged.categoryId !== null) {
      merged.cleared = true;
    }
    merged.updatedAt = new Date().toISOString();
    this.transactions.update(id, {
      accountId: merged.accountId,
      categoryId: merged.categoryId,
      transferAccountId: merged.transferAccountId,
      date: merged.date,
      amountMins: merged.amountMins,
      type: merged.type,
      note: merged.note,
      payee: merged.payee,
      cleared: merged.cleared,
    });
    return this.transactions.findById(id)!;
  }

  deleteTransaction(id: string): void {
    const existing = this.transactions.findById(id);
    if (!existing) throw new NotFoundError('Transaction', id);
    if (existing.deletedAt !== null) return; // idempotent (204)
    this.transactions.softDelete(id, new Date().toISOString());
  }

  listTransactions(filter: TransactionFilter): Transaction[] {
    return this.transactions.list({ ...filter, includeDeleted: false });
  }

  /**
   * Valide un brouillon de transaction et normalise ses champs métier :
   * convention de signe (FR-02), règles par type (FR-10/11/12).
   */
  private applyAndValidate(target: Transaction, input: Partial<CreateTransactionInput>): void {
    if (input.type !== undefined) target.type = input.type;
    if (input.accountId !== undefined) target.accountId = input.accountId.trim();
    if (input.categoryId !== undefined) target.categoryId = input.categoryId;
    if (input.transferAccountId !== undefined) target.transferAccountId = input.transferAccountId;
    if (input.date !== undefined) target.date = input.date;
    if (input.note !== undefined) target.note = input.note;
    if (input.payee !== undefined) {
      const trimmed = (input.payee ?? '').trim();
      target.payee = trimmed === '' ? null : trimmed;
    }
    if (input.cleared !== undefined) target.cleared = input.cleared;

    // --- compte requis ---
    if (!target.accountId) throw new InvalidInputError('account_id est requis');

    // --- date calendaire valide ---
    assertValidDate(target.date);

    // --- montant : grandeur positive en entrée (A3), signe appliqué selon le type (FR-02) ---
    const magnitude: Mins =
      input.amountMins !== undefined ? input.amountMins : Math.abs(target.amountMins);
    if (!isMins(magnitude) || magnitude <= 0) {
      throw new InvalidInputError('amount_mins doit être un entier positif');
    }
    target.amountMins = signedAmount(target.type, magnitude);

    // --- règles par type ---
    switch (target.type) {
      case 'expense': {
        // FR-10 / A2 : une dépense d'un compte DU BUDGET exige une enveloppe.
        // Les comptes hors budget (YNAB4 off-budget) n'exigent pas d'enveloppe ;
        // si le compte n'existe pas encore, ensureReferencesExist lèvera UNKNOWN_ACCOUNT.
        const account = this.accounts.findById(target.accountId);
        // L'import d'un relevé bancaire (source='bank') contourne volontairement FR-10
        // (SPEC §6.5) : une dépense bancaire sans enveloppe est légitime ; c'est le badge
        // UI (§6.6) qui invite à catégoriser, pas un blocage.
        if (!target.categoryId && account !== null && account.onBudget && target.source !== 'bank') {
          throw new BusinessRuleError(EXPENSE_WITHOUT_CATEGORY, 'Une dépense d\'un compte du budget exige une enveloppe (category_id)');
        }
        break;
      }
      case 'income': {
        // FR-11 : le revenu n'exige pas d'enveloppe ; YNAB4 peut en porter une
        // (entrées catégorisées netées dans Outflows) : on la conserve si fournie.
        target.transferAccountId = null;
        break;
      }
      case 'transfer': {
        // FR-12 : deux comptes différents. L'enveloppe est OPTIONNELLE : YNAB4
        // compte les transferts catégorisés en Outflows (règle vérifiée sur l'export).
        if (!target.transferAccountId) {
          throw new BusinessRuleError(TRANSFER_TARGET_REQUIRED, 'Un transfert exige un compte destination (transfer_account_id)');
        }
        assertValidTransfer(target.accountId, target.transferAccountId);
        break;
      }
    }
  }

  /** Vérifie l'existence des références (comptes, enveloppe) — règle métier → 422. */
  private ensureReferencesExist(t: Transaction): void {
    if (!this.accounts.findById(t.accountId)) {
      throw new BusinessRuleError(UNKNOWN_ACCOUNT, `Compte inconnu : ${t.accountId}`);
    }
    if (t.type === 'transfer') {
      if (!this.accounts.findById(t.transferAccountId!)) {
        throw new BusinessRuleError(UNKNOWN_ACCOUNT, `Compte destination inconnu : ${t.transferAccountId}`);
      }
    }
    // Une dépense n'a besoin d'une enveloppe que si le compte est dans le budget ;
    // si une enveloppe est fournie (tout compte), elle doit exister et être active.
    if (t.categoryId !== null) {
      const category = this.categories.findCategoryById(t.categoryId);
      if (!category || category.deletedAt !== null) {
        throw new BusinessRuleError(UNKNOWN_CATEGORY, `Enveloppe inconnue ou supprimée : ${t.categoryId}`);
      }
    }
  }
}