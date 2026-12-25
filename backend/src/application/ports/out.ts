/**
 * Ports sortants (out) — interfaces de persistance.
 * L'infrastructure (SQLite) les implémente ; le domaine/application ne connaît
 * que ces interfaces (D — dépendre d'abstractions).
 */
import type { Account, Allocation, Category, CategoryGroup, SplitLine, Transaction } from '../../domain/entities.js';
import type { Mins, TransactionType } from '../../domain/value-objects/mins.js';

export interface AccountRepository {
  insert(account: Account): void;
  update(id: string, patch: { name?: string; openingBalanceMins?: Mins; onBudget?: boolean; bankId?: string | null }): void;
  close(id: string, closedAt: string): void;
  list(opts: { includeClosed?: boolean }): Account[];
  findById(id: string): Account | null;
}

export interface CategoryRepository {
  insertGroup(group: CategoryGroup): void;
  updateGroup(id: string, name: string): void;
  /** Soft delete du groupe + cascade soft sur ses enveloppes. */
  softDeleteGroup(id: string, deletedAt: string): void;
  listGroups(opts: { includeDeleted?: boolean }): CategoryGroup[];
  findGroupById(id: string): CategoryGroup | null;

  insertCategory(category: Category): void;
  updateCategory(id: string, name: string): void;
  softDeleteCategory(id: string, deletedAt: string): void;
  listCategories(opts: { groupId?: string; includeDeleted?: boolean }): Category[];
  findCategoryById(id: string): Category | null;
}

export interface TransactionFilter {
  accountId?: string;
  categoryId?: string;
  from?: string; // YYYY-MM-DD, inclus
  to?: string;   // YYYY-MM-DD, inclus
  type?: TransactionType;
  q?: string;     // sous-chaîne insensible à la casse sur note
  includeDeleted?: boolean;
}

export interface TransactionRepository {
  insert(transaction: Transaction): void;
  update(id: string, patch: Partial<Omit<Transaction, 'id' | 'createdAt'>>): void;
  softDelete(id: string, deletedAt: string): void;
  findById(id: string): Transaction | null;
  list(filter: TransactionFilter): Transaction[];
}

/**
 * Sous-lignes d'éclats (« Split (multiple categories)… », SPEC.md v2.0 §6.1).
 * Remplacement en lot par transaction (atomique côté use case).
 */
export interface SplitRepository {
  /** Remplace intégralement les sous-lignes d'une transaction (position = ordre). */
  replaceFor(transactionId: string, lines: ReadonlyArray<SplitLine>): void;
  /** Sous-lignes des transactions données (ordre position par transaction). */
  listForTransactionIds(ids: readonly string[]): SplitLine[];
  /** Toutes les sous-lignes (agrégations budget). */
  listAll(): SplitLine[];
}

export interface ImportRepository {
  /** true si cette empreinte a déjà été importée (quel que soit le lot). */
  existsFingerprint(fingerprint: string): boolean;
  /** Toutes les empreintes déjà enregistrées (lot courant exclu : snapshot au début de l'import). */
  listFingerprints(): string[];
  /** Trace qu'une transaction a été créée par un import (batch + empreinte). */
  record(input: { batchId: string; fingerprint: string; transactionId: string }): void;
}

export interface AllocationRepository {
  /** Remplace intégralement les allocations du mois (transactionnel, FR-15). */
  replaceForMonth(month: string, allocations: ReadonlyArray<{ categoryId: string; allocatedMins: Mins }>): void;
  listForMonth(month: string): Allocation[];
  /** Historique complet (tous mois) — pour la chaîne Solde carry-over (FR-3). */
  listAll(): Allocation[];
}

export interface CategoryBalanceRepository {
  /** Remplace intégralement les soldes YNAB4 importés du mois (snapshot « Category Balance »). */
  replaceForMonth(month: string, balances: ReadonlyArray<{ categoryId: string; balanceMins: Mins }>): void;
  listForMonth(month: string): Array<{ categoryId: string; balanceMins: Mins }>;
  /** Tout l'historique importé (tous mois) — pour semer le carry-over au-delà de la fenêtre exportée. */
  listAll(): Array<{ categoryId: string; month: string; balanceMins: Mins }>;
}