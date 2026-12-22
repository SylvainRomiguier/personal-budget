/**
 * C1 — Correction de l'import : dédup par empreinte ne doit plus confondre des
 * transferts légitimes (même date, même compte source, même montant), ni double-compter
 * les paires miroirs dont un payeur est composé (« null / Transfer : X »).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSqliteStores, type SqliteStores } from '../../src/infrastructure/sqlite/index.js';
import { createUseCases } from '../../src/container.js';
import { Ynab4ImportServiceImpl } from '../../src/application/import/ynab4-import-service.js';
import { accountBalanceMins } from '../../src/domain/services/budget-service.js';

const FIXTURE = readFileSync(join(__dirname, '..', 'fixtures', 'ynab4-register-dedup.tsv'), 'utf8');

let stores: SqliteStores;
let importService: Ynab4ImportServiceImpl;

beforeEach(() => {
  process.env.YNAB4_ON_BUDGET_ACCOUNTS = 'Courant';
  stores = createSqliteStores(':memory:');
  const useCases = createUseCases(stores);
  importService = new Ynab4ImportServiceImpl(stores.accounts, stores.categories, stores.imports, useCases.transactions, stores.allocations, stores.categoryBalances);
});

function balanceOf(name: string): number {
  const account = stores.accounts.list({ includeClosed: true }).find((a) => a.name === name)!;
  return accountBalanceMins(account, stores.transactions.list({ accountId: account.id }));
}

describe('C1 — import : transferts homogènes et payeurs composés', () => {
  it('conserve les transferts de même date/montant vers des comptes différents', () => {
    const summary = importService.importRegister(FIXTURE);
    const transfers = stores.transactions.list({}).filter((t) => t.type === 'transfer');
    expect(transfers).toHaveLength(3); // Courant→AV1, Courant→AV2, Courant→AV1 (50 €)
    expect(summary.transactionsSkippedDuplicate).toBe(3); // 3 paires miroirs fusionnées
  });

  it('soldes par compte égaux au Running Balance YNAB4', () => {
    importService.importRegister(FIXTURE);
    expect(balanceOf('Courant')).toBe(-807000); // -4000 -4000 -50 -20 (PRLV)
    expect(balanceOf('AV1')).toBe(405000);
    expect(balanceOf('AV2')).toBe(400000);
  });

  it('un payeur composé (« null / Transfer : X ») ne double-compte pas', () => {
    importService.importRegister(FIXTURE);
    // La paire 50 € doit être un unique transfert, pas un expense + un income.
    const transfers = stores.transactions.list({}).filter((t) => t.type === 'transfer' && t.amountMins === 5000);
    expect(transfers).toHaveLength(1);
    expect(balanceOf('AV1')).toBe(405000); // +4000 +50, pas +50 compté deux fois
  });

  it('ré-import idempotent : aucune duplication inter-imports', () => {
    const first = importService.importRegister(FIXTURE);
    expect(first.transactionsCreated).toBeGreaterThan(0);
    const second = importService.importRegister(FIXTURE);
    expect(second.transactionsCreated).toBe(0);
    expect(stores.transactions.list({}).length).toBe(first.transactionsCreated);
  });
});