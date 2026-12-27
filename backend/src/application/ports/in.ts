/**
 * Ports entrants (in) — interfaces des cas d'usage.
 * Interfaces étroites (I) : chaque couche ne dépend que de ce dont elle a besoin.
 */
import type { Account, Category, CategoryGroup, Transaction } from '../../domain/entities.js';
import type { Mins, TransactionSource, TransactionType } from '../../domain/value-objects/mins.js';
import type { MonthBudgetView } from '../../domain/services/budget-service.js';
import type { NetWorthView } from '../../domain/services/net-worth-service.js';
import type { TransactionFilter } from './out.js';

export interface CreateAccountInput {
  name: string;
  openingBalanceMins?: Mins;
  bankId?: string | null;
}

export interface AccountUseCases {
  createAccount(input: CreateAccountInput): Account;
  renameAccount(id: string, name: string): Account;
  updateAccount(id: string, patch: { name?: string; openingBalanceMins?: Mins; onBudget?: boolean; bankId?: string | null }): Account;
  closeAccount(id: string): void;
  listAccounts(opts: { includeClosed?: boolean }): Account[];
}

export interface GroupUseCases {
  createGroup(name: string): CategoryGroup;
  renameGroup(id: string, name: string): CategoryGroup;
  deleteGroup(id: string): void;
  listGroups(opts: { includeDeleted?: boolean }): CategoryGroup[];
}

export interface CategoryUseCases {
  createCategory(input: { groupId: string; name: string }): Category;
  renameCategory(id: string, name: string): Category;
  deleteCategory(id: string): void;
  listCategories(opts: { groupId?: string; includeDeleted?: boolean }): Category[];
}

/**
 * Sous-ligne d'un éclat en entrée API (SPEC.md v2.0 §6.1) : montants en GRANDEURS
 * POSITIVES (FR-02 / A3) — le backend applique le signe selon le type de la parente.
 * R2 : `transferAccountId` OU `payee`, jamais les deux.
 */
export interface SplitLineInput {
  categoryId?: string | null;
  transferAccountId?: string | null;
  payee?: string | null;
  amountMins: Mins; // grandeur positive
}

export interface CreateTransactionInput {
  accountId: string;
  categoryId?: string | null;
  transferAccountId?: string | null;
  date: string; // YYYY-MM-DD
  amountMins: Mins; // grandeur positive (FR-02 / A3)
  type: TransactionType;
  note?: string | null;
  payee?: string | null;
  /** YNAB4 : réglée (défaut true). Le pied de page du registre dérive de ce drapeau. */
  cleared?: boolean;
  /** Origine de la ligne (défaut 'manual'). L'import d'un relevé bancaire passe 'bank'. */
  source?: TransactionSource;
  /**
   * Éclat (« Split (multiple categories)… ») : absent = inchangé (PATCH) ou aucun
   * éclat (POST) ; tableau non vide = remplace l'ensemble des sous-lignes (Σ == montant
   * global, R1) ; tableau vide = supprime l'éclat.
   */
  splits?: SplitLineInput[];
}

export type UpdateTransactionInput = Partial<CreateTransactionInput>;

/** Corps de POST /api/accounts/:id/reconcile (SPEC.md v3.0 §6.1). */
export interface ReconcileAccountInput {
  date: string; // YYYY-MM-DD — date de rapprochement (sert à l'ajustement, R5)
  balanceMins: Mins; // solde déclaré par l'utilisateur (signé, FR-02)
}

/** Résultat d'une réconciliation : ajustement créé (null si solde conforme) + écart. */
export interface ReconcileResult {
  adjustment: Transaction | null;
  differenceMins: Mins;
}

export interface TransactionUseCases {
  createTransaction(input: CreateTransactionInput): Transaction;
  updateTransaction(id: string, patch: UpdateTransactionInput): Transaction;
  deleteTransaction(id: string): void;
  listTransactions(filter: TransactionFilter): Transaction[];
  /** Fusion manuelle (SPEC §6.7) : keep (manual) garde son enveloppe, merge (bank) est soft-deleté. */
  mergeTransactions(keepId: string, mergeId: string): Transaction;
  /** Réconciliation d'un compte (SPEC.md v3.0) : ajustement si écart, cadenas sur les réglées. */
  reconcileAccount(accountId: string, input: ReconcileAccountInput): ReconcileResult;
}

export interface ImportSummary {
  accountsCreated: number;
  groupsCreated: number;
  categoriesCreated: number;
  transactionsCreated: number;
  transactionsSkippedDuplicate: number;
  rowsSkippedZeroAmount: number;
}

export interface ImportBudgetSummary {
  monthsImported: number;
  groupsCreated: number;
  categoriesCreated: number;
  allocationsWritten: number;
}

export interface Ynab4ImportUseCases {
  /** Importe un export registre YNAB4 (CSV tabulé) et retourne un résumé. */
  importRegister(text: string): ImportSummary;
  /** C2 : importe un export Budget YNAB4 (CSV tabulé) — tous les mois de l'historique. */
  importBudget(text: string): ImportBudgetSummary;
}

// --- Import d'un relevé bancaire LCL (SPEC « Import relevé bancaire ») ---

/** Ligne du relevé appariée automatiquement à une transaction existante. */
export interface BankImportMatchedEntry {
  transaction_id: string;
  date: string;
  amount_mins: number; // signé (dépense négative)
  enriched: string[]; // champs complétésCar vides (ex. ['payee', 'note'])
}

/** Ligne du relevé ayant créé une nouvelle transaction (non appariée ou ambiguë). */
export interface BankImportCreatedEntry {
  transaction_id: string;
  date: string;
  amount_mins: number; // signé
  payee: string | null;
}

/** Ligne du relevé laissée sans appariement certain (ex-æquo de candidats). */
export interface BankImportAmbiguousEntry {
  date: string;
  amount_mins: number; // signé
  candidates: number;
}

/** Rapport d'import d'un relevé bancaire (JSON snake_case, SPEC §8). */
export interface BankImportReport {
  account_id: string;
  bank_id: string | null;
  bank_id_mismatch: boolean;
  period: { from: string; to: string };
  opening_balance_mins: number;
  closing_balance_mins: number;
  file_transactions: number;
  matched: BankImportMatchedEntry[];
  created: BankImportCreatedEntry[];
  ambiguous: BankImportAmbiguousEntry[];
}

export interface BankImportUseCases {
  /** Importe un relevé bancaire LCL pour un compte ; applique l'import (atomique) et rapporte. */
  importBankLcl(input: { accountId: string; text: string }): BankImportReport;
}

export interface BudgetUseCases {
  monthBudget(month: string): MonthBudgetView;
  readyToAssign(month: string): { month: string; incomeMins: Mins; allocatedMins: Mins; readyToAssignMins: Mins };
  setMonthAllocations(month: string, allocations: ReadonlyArray<{ categoryId: string; allocatedMins: Mins }>): void;
}

export interface ReportUseCases {
  /**
   * Série mensuelle « Valeur nette » (SPEC.md §5). from/to : mois YYYY-MM bornes
   * incluses (défauts : 1er mois d'activité → mois courant) ; accountIds : filtrage
   * optionnel des comptes de la série.
   */
  netWorth(from?: string, to?: string, accountIds?: readonly string[]): NetWorthView;
}