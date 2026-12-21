/**
 * C2 — import du fichier Budget.csv YNAB4 : seuls les mois >= 2026-12 alimentent
 * budget_allocations (« budgétisé » de l'écran Budget mensuel) ; les mois
 * antérieurs sont ignorés (décision utilisateur 2026-12-21).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSqliteStores, type SqliteStores } from '../../src/infrastructure/sqlite/index.js';
import { createUseCases } from '../../src/container.js';
import { Ynab4ImportServiceImpl } from '../../src/application/import/ynab4-import-service.js';

const REGISTER = readFileSync(join(__dirname, '..', 'fixtures', 'ynab4-register-sample.tsv'), 'utf8');
const BUDGET = readFileSync(join(__dirname, '..', 'fixtures', 'ynab4-budget-sample.tsv'), 'utf8');

let stores: SqliteStores;
let importService: Ynab4ImportServiceImpl;

beforeEach(() => {
  process.env.YNAB4_ON_BUDGET_ACCOUNTS = 'Courant';
  stores = createSqliteStores(':memory:');
  const useCases = createUseCases(stores);
  importService = new Ynab4ImportServiceImpl(stores.accounts, stores.categories, stores.imports, useCases.transactions, stores.allocations);
});

function allocated(categoryName: string, month: string): number {
  const category = stores.categories.listCategories({ includeDeleted: false }).find((c) => c.name === categoryName);
  if (!category) return -1;
  return stores.allocations.listForMonth(month).find((a) => a.categoryId === category.id)?.allocatedMins ?? 0;
}

describe('C2 — import Budget.csv (mois >= 2026-12 uniquement)', () => {
  it('alimente budget_allocations pour déc 2026+ et ignore les mois antérieurs', () => {
    importService.importRegister(REGISTER);
    const summary = importService.importBudget(BUDGET);

    expect(allocated('Buts:Alimentation', '2026-12')).toBe(30000);
    expect(allocated('Buts:Epargne', '2026-12')).toBe(0);
    expect(allocated('Buts:Alimentation', '2027-01')).toBe(35000);
    expect(allocated('Buts:Alimentation', '2016-03')).toBe(0); // mois ignoré
    expect(summary.rowsSkippedBefore2026).toBe(1);
  });

  it('ré-import idempotent : pas de doublons', () => {
    importService.importRegister(REGISTER);
    importService.importBudget(BUDGET);
    importService.importBudget(BUDGET);
    expect(allocated('Buts:Alimentation', '2026-12')).toBe(30000);
    expect(stores.allocations.listForMonth('2026-12')).toHaveLength(2);
  });

  it('crée l\'enveloppe manquante si le Budget.csv en mentionne une absente du registre', () => {
    importService.importRegister(REGISTER);
    importService.importBudget(BUDGET);
    // "Buts:Epargne" n'existe pas dans le registre d'exemple : elle doit être créée.
    expect(stores.categories.listCategories({ includeDeleted: false }).some((c) => c.name === 'Buts:Epargne')).toBe(true);
  });
});