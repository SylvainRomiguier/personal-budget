/**
 * Enveloppe infrastructure SQLite : construit la base et ses repositories.
 * Seule frontière du backend autorisée à toucher better-sqlite3.
 */
import { openDatabase, type SqlDatabase } from './database.js';
import { SqliteAccountRepository } from './repositories/account-repository.js';
import { SqliteCategoryRepository } from './repositories/category-repository.js';
import { SqliteTransactionRepository } from './repositories/transaction-repository.js';
import { SqliteAllocationRepository } from './repositories/allocation-repository.js';
import { SqliteCategoryBalanceRepository } from './repositories/category-balance-repository.js';
import { SqliteImportRepository } from './repositories/import-repository.js';
import { SqliteSplitRepository } from './repositories/split-repository.js';
import type {
  AccountRepository,
  AllocationRepository,
  CategoryBalanceRepository,
  CategoryRepository,
  ImportRepository,
  SplitRepository,
  TransactionRepository,
} from '../../application/ports/out.js';

export interface SqliteStores {
  db: SqlDatabase;
  accounts: AccountRepository;
  categories: CategoryRepository;
  transactions: TransactionRepository;
  allocations: AllocationRepository;
  categoryBalances: CategoryBalanceRepository;
  imports: ImportRepository;
  splits: SplitRepository;
}

export function createSqliteStores(path: string = ':memory:'): SqliteStores {
  const db = openDatabase(path);
  return {
    db,
    accounts: new SqliteAccountRepository(db),
    categories: new SqliteCategoryRepository(db),
    transactions: new SqliteTransactionRepository(db),
    allocations: new SqliteAllocationRepository(db),
    categoryBalances: new SqliteCategoryBalanceRepository(db),
    imports: new SqliteImportRepository(db),
    splits: new SqliteSplitRepository(db),
  };
}