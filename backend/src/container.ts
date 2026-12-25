/**
 * Composition root — câble stores SQLite + cas d'usage.
 * Seule couche autorisée à connaître à la fois l'infrastructure et les ports.
 */
import type { SqliteStores } from './infrastructure/sqlite/index.js';
import { createSqliteStores } from './infrastructure/sqlite/index.js';
import { AccountUseCasesImpl } from './application/usecases/account-use-cases.js';
import { CategoryUseCasesImpl, GroupUseCasesImpl } from './application/usecases/group-category-use-cases.js';
import { TransactionUseCasesImpl } from './application/usecases/transaction-use-cases.js';
import { BankImportUseCasesImpl } from './application/usecases/bank-import-use-cases.js';
import { BudgetUseCasesImpl } from './application/usecases/budget-use-cases.js';
import { ReportUseCasesImpl } from './application/usecases/report-use-cases.js';
import { Ynab4ImportServiceImpl } from './application/import/ynab4-import-service.js';
import type { UseCases } from './presentation/http/routes.js';

export function createUseCases(stores: SqliteStores, opts: { nowMonth?: () => string } = {}): UseCases {
  // Atomicité multi-repositories (SPEC §8) : enveloppe better-sqlite3 sans fuiter dans application.
  const runInTransaction = <T,>(fn: () => T): T => stores.db.transaction(fn)();
  const transactions = new TransactionUseCasesImpl(stores.transactions, stores.categories, stores.accounts, stores.splits, runInTransaction);
  return {
    accounts: new AccountUseCasesImpl(stores.accounts),
    groups: new GroupUseCasesImpl(stores.categories),
    categories: new CategoryUseCasesImpl(stores.categories),
    transactions,
    imports: new Ynab4ImportServiceImpl(stores.accounts, stores.categories, stores.imports, transactions, stores.allocations, stores.categoryBalances),
    bankImports: new BankImportUseCasesImpl(stores.accounts, transactions, runInTransaction),
    budget: new BudgetUseCasesImpl(stores.transactions, stores.categories, stores.allocations, stores.accounts, stores.categoryBalances, stores.splits, opts.nowMonth),
    reports: new ReportUseCasesImpl(stores.accounts, stores.transactions, opts.nowMonth),
  };
}

export interface AppContainer {
  stores: SqliteStores;
  useCases: UseCases;
}

export function createContainer(dbPath: string): AppContainer {
  const stores = createSqliteStores(dbPath);
  return { stores, useCases: createUseCases(stores) };
}