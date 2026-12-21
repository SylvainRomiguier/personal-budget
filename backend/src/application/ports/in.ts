/**
 * Ports entrants (in) — interfaces des cas d'usage.
 * Interfaces étroites (I) : chaque couche ne dépend que de ce dont elle a besoin.
 */
import type { Account, Allocation, Category, CategoryGroup, Transaction } from '../../domain/entities.js';
import type { Mins, TransactionType } from '../../domain/value-objects/mins.js';
import type { MonthBudgetView } from '../../domain/services/budget-service.js';
import type { TransactionFilter } from './out.js';

export interface CreateAccountInput {
  name: string;
  openingBalanceMins?: Mins;
}

export interface AccountUseCases {
  createAccount(input: CreateAccountInput): Account;
  renameAccount(id: string, name: string): Account;
  updateAccount(id: string, patch: { name?: string; openingBalanceMins?: Mins; onBudget?: boolean }): Account;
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
}

export type UpdateTransactionInput = Partial<CreateTransactionInput>;

export interface TransactionUseCases {
  createTransaction(input: CreateTransactionInput): Transaction;
  updateTransaction(id: string, patch: UpdateTransactionInput): Transaction;
  deleteTransaction(id: string): void;
  listTransactions(filter: TransactionFilter): Transaction[];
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
  rowsSkippedBefore2026: number;
}

export interface Ynab4ImportUseCases {
  /** Importe un export registre YNAB4 (CSV tabulé) et retourne un résumé. */
  importRegister(text: string): ImportSummary;
  /** C2 : importe un export Budget YNAB4 (CSV tabulé), mois >= 2026-01 seulement. */
  importBudget(text: string): ImportBudgetSummary;
}

export interface BudgetUseCases {
  monthBudget(month: string): MonthBudgetView;
  readyToAssign(month: string): { month: string; incomeMins: Mins; allocatedMins: Mins; readyToAssignMins: Mins };
  setMonthAllocations(month: string, allocations: ReadonlyArray<{ categoryId: string; allocatedMins: Mins }>): void;
}