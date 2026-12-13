/**
 * Composition root — câble stores SQLite + cas d'usage.
 * Seule couche autorisée à connaître à la fois l'infrastructure et les ports.
 */
import type { SqliteStores } from './infrastructure/sqlite/index.js';
import { createSqliteStores } from './infrastructure/sqlite/index.js';
import { AccountUseCasesImpl } from './application/usecases/account-use-cases.js';
import { CategoryUseCasesImpl, GroupUseCasesImpl } from './application/usecases/group-category-use-cases.js';
import { TransactionUseCasesImpl } from './application/usecases/transaction-use-cases.js';
import { BudgetUseCasesImpl } from './application/usecases/budget-use-cases.js';
import type { UseCases } from './presentation/http/routes.js';

export function createUseCases(stores: SqliteStores): UseCases {
  return {
    accounts: new AccountUseCasesImpl(stores.accounts),
    groups: new GroupUseCasesImpl(stores.categories),
    categories: new CategoryUseCasesImpl(stores.categories),
    transactions: new TransactionUseCasesImpl(stores.transactions, stores.categories, stores.accounts),
    budget: new BudgetUseCasesImpl(stores.transactions, stores.categories, stores.allocations),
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