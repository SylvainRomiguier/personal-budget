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
import type { SplitLine, Transaction } from '../../domain/entities.js';
import { BusinessRuleError, InvalidInputError, NotFoundError } from '../../domain/errors.js';
import { isMins, signedAmount, type Mins } from '../../domain/value-objects/mins.js';
import { assertValidTransfer } from '../../domain/services/transfer-service.js';
import type { AccountRepository, CategoryRepository, SplitRepository, TransactionFilter, TransactionRepository } from '../ports/out.js';
import type { CreateTransactionInput, ReconcileAccountInput, ReconcileResult, SplitLineInput, TransactionUseCases, UpdateTransactionInput } from '../ports/in.js';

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
/** R1 (SPEC.md v2.0 §6.1) : Σ sous-lignes ≠ montant global de la parente. */
export const SPLIT_TOTAL_MISMATCH = 'split_total_mismatch';
/** R6 (SPEC.md v2.0 §6.1) : sous-ligne d'un transfert avec un autre compte que la parente. */
export const SPLIT_TRANSFER_CONFLICT = 'split_transfer_conflict';

/** Format monétaire lisible pour les messages métier (affichage uniquement). */
function fmtMins(m: Mins): string {
  const sign = m < 0 ? '-' : '';
  return `${sign}${(Math.abs(m) / 100).toFixed(2).replace('.', ',')} €`;
}

export class TransactionUseCasesImpl implements TransactionUseCases {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly categories: CategoryRepository,
    private readonly accounts: AccountRepository,
    private readonly splits: SplitRepository,
    private readonly runInTransaction: <T>(fn: () => T) => T,
  ) {}

  /**
   * Fusion manuelle (SPEC §6.7) : combine une transaction saisie à la main (keep, qui garde
   * son enveloppe) et une ligne bancaire (merge, soft-deletée). Date/montant suivent le fichier
   * (banque, décision Q2) ; payee/note complétés si vides ; keep devient réglée (cleared=1).
   * Toute autre combinaison (comptes différents, deux manual, deux bank) → 422.
   */
  /**
   * Réconciliation d'un compte (SPEC.md v3.0) : compare le solde saisi au solde de
   * référence (opening + Σ contributions des réglées, B1) ; si différent, crée la
   * transaction d'ajustement (R5) puis pose le cadenas sur toutes les réglées (R4/R5).
   * Les non réglées ne sont jamais touchées (R6) ; le cadenas ne bloque rien (R7).
   */
  reconcileAccount(accountId: string, input: ReconcileAccountInput): ReconcileResult {
    assertValidDate(input.date);
    if (!isMins(input.balanceMins)) {
      throw new InvalidInputError('balance_mins doit être un entier signé');
    }
    const account = this.accounts.findById(accountId);
    if (!account) throw new NotFoundError('Account', accountId);
    const clearedRows = this.transactions
      .list({ accountId, includeDeleted: false })
      .filter((t) => t.cleared);
    const reference = account.openingBalanceMins + clearedRows.reduce((s, t) => s + this.contributionTo(accountId, t), 0);
    const difference = input.balanceMins - reference;
    const now = new Date().toISOString();
    let adjustment: Transaction | null = null;
    this.runInTransaction(() => {
      if (difference !== 0) {
        // R5 : ajustement dépense (écart négatif) ou revenu (écart positif), signé selon FR-02.
        adjustment = {
          id: randomUUID(),
          accountId,
          categoryId: null,
          transferAccountId: null,
          date: input.date,
          amountMins: difference,
          type: difference > 0 ? 'income' : 'expense',
          note: `Saisie automatique — réconciliation au ${input.date}`,
          payee: 'Ajustement de rapprochement',
          source: 'reconciliation',
          cleared: true,
          reconciled: true,
          deletedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        this.transactions.insert(adjustment);
      }
      // R4/R5 : cadenas sur toutes les transactions réglées du compte (dont l'ajustement).
      for (const t of clearedRows) this.transactions.update(t.id, { reconciled: true, updatedAt: now });
    });
    return { adjustment, differenceMins: difference };
  }

  /** Contribution d'une transaction au solde réglé du compte (B1 : transfert = débit/crédit). */
  private contributionTo(accountId: string, t: Transaction): number {
    if (t.type === 'transfer') {
      if (t.accountId === accountId) return -t.amountMins;
      if (t.transferAccountId === accountId) return t.amountMins;
      return 0;
    }
    return t.accountId === accountId ? t.amountMins : 0;
  }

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
      // R1 : si keep portait un éclat, le montant changeant peut déséquilibrer le Σ ;
      // on refuse plutôt que de laisser un éclat incohérent en base.
      const keepSplits = this.splits.listForTransactionIds([keepId]);
      if (keepSplits.length > 0) {
        this.validateSplitLines(this.transactions.findById(keepId)!, keepSplits);
      }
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
      // SPEC.md v3.0 : le « cadenas » ne se pose que par la réconciliation.
      reconciled: false,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.applyAndValidate(draft, input, (input.splits?.length ?? 0) > 0);
    this.ensureReferencesExist(draft);
    const lines = this.resolveSplits(draft, input.splits, []);
    this.runInTransaction(() => {
      this.transactions.insert(draft);
      if (lines.length > 0) this.splits.replaceFor(draft.id, lines);
    });
    draft.splits = lines.length > 0 ? lines : undefined;
    return draft;
  }

  updateTransaction(id: string, patch: UpdateTransactionInput): Transaction {
    const existing = this.transactions.findById(id);
    if (!existing) throw new NotFoundError('Transaction', id);
    const merged: Transaction = { ...existing };
    const existingSplits = this.splits.listForTransactionIds([id]);
    // FR-10 parent : exempté quand des sous-lignes existent (ou seront écrites) —
    // c'est R3 qui exige une enveloppe par sous-ligne, pas la parente.
    const splitsProvided = patch.splits === undefined ? existingSplits.length > 0 : patch.splits.length > 0;
    this.applyAndValidate(merged, patch, splitsProvided);
    this.ensureReferencesExist(merged);
    // Règle « enveloppe ⇒ réglée » (SPEC §6.5) : attribuer une enveloppe à une
    // transaction bancaire d'abord non catégorisée (category_id NULL → non null) la règle
    // (cleared = 1). Uniquement pour source='bank' ; le comportement manuel est inchangé.
    if (existing.source === 'bank' && existing.categoryId === null && merged.categoryId !== null) {
      merged.cleared = true;
    }
    merged.updatedAt = new Date().toISOString();
    const lines = this.resolveSplits(merged, patch.splits, existingSplits);
    this.runInTransaction(() => {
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
      this.splits.replaceFor(id, lines);
    });
    const updated = this.transactions.findById(id)!;
    updated.splits = lines.length > 0 ? lines : undefined;
    return updated;
  }

  deleteTransaction(id: string): void {
    const existing = this.transactions.findById(id);
    if (!existing) throw new NotFoundError('Transaction', id);
    if (existing.deletedAt !== null) return; // idempotent (204)
    this.transactions.softDelete(id, new Date().toISOString());
  }

  listTransactions(filter: TransactionFilter): Transaction[] {
    const list = this.transactions.list({ ...filter, includeDeleted: false });
    const byTx = new Map<string, SplitLine[]>();
    for (const s of this.splits.listForTransactionIds(list.map((t) => t.id))) {
      const lines = byTx.get(s.transactionId);
      if (lines) lines.push(s);
      else byTx.set(s.transactionId, [s]);
    }
    for (const t of list) t.splits = byTx.get(t.id);
    return list;
  }

  /**
   * Résout les sous-lignes d'un éclat (SPÉC.md v2.0 §6.1) : entrée API absente ⇒ on
   * re-vérifie les sous-lignes existantes contre la nouvelle parente ; entrée présente ⇒
   * on remplace l'ensemble (tableau vide = suppression). Montants en grandeurs
   * positives en entrée, signés ici selon le type de la parente (FR-02).
   */
  private resolveSplits(
    parent: Transaction,
    input: SplitLineInput[] | undefined,
    existing: SplitLine[],
  ): SplitLine[] {
    let lines: SplitLine[];
    if (input === undefined) {
      lines = existing;
    } else {
      lines = input.map((s, index) => {
        if (!isMins(s.amountMins) || s.amountMins <= 0) {
          throw new InvalidInputError('amount_mins d\'une sous-ligne doit être un entier positif');
        }
        const payee = (s.payee ?? '').trim();
        const transferAccountId = s.transferAccountId ?? null;
        if (transferAccountId !== null && payee !== '') {
          throw new InvalidInputError(
            'Une sous-ligne d\'éclat porte soit un compte de transfert, soit un bénéficiaire, pas les deux (R2)',
          );
        }
        return {
          id: randomUUID(),
          transactionId: parent.id,
          position: index,
          categoryId: s.categoryId ?? null,
          transferAccountId,
          payee: payee === '' ? null : payee,
          amountMins: signedAmount(parent.type, s.amountMins),
        };
      });
    }
    this.validateSplitLines(parent, lines);
    // Invariant : si des sous-lignes existent, la parente ne porte plus d'enveloppe
    // propre — les agrégations budget passent par les sous-lignes.
    if (lines.length > 0) parent.categoryId = null;
    return lines;
  }

  /** Règles R2→R4, R6 sur UNE sous-ligne d'éclat (SPÉC.md v2.0 §6.1). */
  private validateSplitLine(parent: Transaction, line: SplitLine): void {
    if (line.transferAccountId !== null && line.payee !== null) {
      throw new InvalidInputError(
        'Une sous-ligne d\'éclat porte soit un compte de transfert, soit un bénéficiaire, pas les deux (R2)',
      );
    }
    if (line.transferAccountId !== null) {
      if (!this.accounts.findById(line.transferAccountId)) {
        throw new BusinessRuleError(UNKNOWN_ACCOUNT, `Compte inconnu : ${line.transferAccountId}`);
      }
      assertValidTransfer(parent.accountId, line.transferAccountId);
      if (parent.type === 'transfer' && line.transferAccountId !== parent.transferAccountId) {
        throw new BusinessRuleError(
          SPLIT_TRANSFER_CONFLICT,
          'Dans un éclat de transfert, chaque sous-ligne porte le compte de la parente (R6)',
        );
      }
    }
    if (line.categoryId !== null) {
      const category = this.categories.findCategoryById(line.categoryId);
      if (!category || category.deletedAt !== null) {
        throw new BusinessRuleError(UNKNOWN_CATEGORY, `Enveloppe inconnue ou supprimée : ${line.categoryId}`);
      }
      return;
    }
    // R3 : enveloppe exigée par sous-ligne pour une dépense d'un compte du budget.
    const account = this.accounts.findById(parent.accountId);
    if (parent.type === 'expense' && account !== null && account.onBudget && parent.source !== 'bank') {
      throw new BusinessRuleError(
        EXPENSE_WITHOUT_CATEGORY,
        'Chaque sous-ligne d\'une dépense d\'un compte du budget exige une enveloppe (R3)',
      );
    }
  }

  /** R1→R6 sur l'ensemble des sous-lignes d'un éclat (SPÉC.md v2.0 §6.1). */
  private validateSplitLines(parent: Transaction, lines: SplitLine[]): void {
    if (lines.length === 0) return;
    for (const line of lines) this.validateSplitLine(parent, line);
    // R1 : Σ sous-lignes == montant signé de la parente.
    const sum = lines.reduce((acc, line) => acc + line.amountMins, 0);
    if (sum !== parent.amountMins) {
      throw new BusinessRuleError(
        SPLIT_TOTAL_MISMATCH,
        `La somme des sous-lignes (${fmtMins(sum)}) ne correspond pas au montant global (${fmtMins(parent.amountMins)}) — écart : ${fmtMins(sum - parent.amountMins)}`,
      );
    }
  }

  /**
   * Valide un brouillon de transaction et normalise ses champs métier :
   * convention de signe (FR-02), règles par type (FR-10/11/12).
   */
  private applyAndValidate(target: Transaction, input: Partial<CreateTransactionInput>, splitsPresent: boolean): void {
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
    const magnitude: Mins = input.amountMins ?? Math.abs(target.amountMins);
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
        if (
          !target.categoryId &&
          account !== null &&
          account.onBudget &&
          target.source !== 'bank' &&
          target.source !== 'reconciliation' && // ajustement de réconciliation : warning UI, pas blocage (R7)
          !splitsPresent // un éclat porte ses enveloppes par sous-ligne (R3)
        ) {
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