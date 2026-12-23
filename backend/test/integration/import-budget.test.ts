/**
 * C2 — import du fichier Budget.csv YNAB4 : TOUS les mois alimentent
 * budget_allocations (« budgétisé » de l'écran Budget mensuel), afin que la
 * chaîne Solde recalcule le carry-over YNAB depuis le premier mois du fichier
 * (décision utilisateur : importer l'historique complet).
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
  importService = new Ynab4ImportServiceImpl(stores.accounts, stores.categories, stores.imports, useCases.transactions, stores.allocations, stores.categoryBalances);
});

function allocated(categoryName: string, month: string): number {
  const category = stores.categories.listCategories({ includeDeleted: false }).find((c) => c.name === categoryName);
  if (!category) return -1;
  return stores.allocations.listForMonth(month).find((a) => a.categoryId === category.id)?.allocatedMins ?? 0;
}

/** Cas d'usage budget avec un « mois courant » fixe (déterminisme). */
function budgetWithNow(nowMonth: string) {
  return createUseCases(stores, { nowMonth: () => nowMonth }).budget;
}

describe('C2 — import Budget.csv (tous les mois)', () => {
  it('alimente budget_allocations pour tous les mois du fichier, y compris les mois anciens', () => {
    importService.importRegister(REGISTER);
    const summary = importService.importBudget(BUDGET);

    expect(allocated('Buts:Alimentation', '2026-12')).toBe(30000);
    expect(allocated('Buts:Epargne', '2026-12')).toBe(0);
    expect(allocated('Buts:Alimentation', '2027-01')).toBe(35000);
    expect(allocated('Buts:Alimentation', '2016-03')).toBe(30000); // historique complet
    expect(summary.monthsImported).toBe(3);
  });

  it('ré-import idempotent : pas de doublons', () => {
    importService.importRegister(REGISTER);
    importService.importBudget(BUDGET);
    importService.importBudget(BUDGET);
    expect(allocated('Buts:Alimentation', '2026-12')).toBe(30000);
    expect(stores.allocations.listForMonth('2026-12')).toHaveLength(2);
  });

  it('mois passés : la colonne SOLDE affiche le snapshot « Category Balance » importé tel quel', () => {
    importService.importRegister(REGISTER);
    importService.importBudget(BUDGET);
    const cat = stores.categories.listCategories({ includeDeleted: false }).find((c) => c.name === 'Buts:Alimentation');
    expect(cat).toBeDefined();
    // Fixture : « décembre 2026 » Buts:Alimentation → Category Balance 4.695,75 €
    expect(stores.categoryBalances.listForMonth('2026-12').find((b) => b.categoryId === cat!.id)?.balanceMins).toBe(469575);
    // « maintenant » = janvier 2027 → décembre 2026 est un mois PASSÉ : snapshot tel quel.
    const view = budgetWithNow('2027-01').monthBudget('2026-12');
    const row = view.groups.flatMap((g) => g.categories).find((c) => c.categoryId === cat!.id);
    expect(row?.balanceMins).toBe(469575);
  });

  it('mois courant : SOLDE = carry-over depuis le dernier mois snapshot, pas le snapshot importé', () => {
    importService.importRegister(REGISTER);
    importService.importBudget(BUDGET);
    const cat = stores.categories.listCategories({ includeDeleted: false }).find((c) => c.name === 'Buts:Alimentation');
    // « maintenant » = décembre 2026 → mois courant : la chaîne calculée prend le relais.
    // Anchor = 2016-03 (dernier mois importé < 2026-12), snapshot 0 →
    // balance(2026-12) = 0 + Σ alloué − Σ dépensé sur la chaîne = alloué(2026-12) − dépensé(2026-12) = 30000 − 0.
    const view = budgetWithNow('2026-12').monthBudget('2026-12');
    const row = view.groups.flatMap((g) => g.categories).find((c) => c.categoryId === cat!.id);
    expect(row?.balanceMins).toBe(30000);
    expect(row?.balanceMins).not.toBe(469575); // le snapshot n'est pas utilisé pour le mois courant
  });

  it('mois futurs : également carry-over (snapshot importé ignoré)', () => {
    importService.importRegister(REGISTER);
    importService.importBudget(BUDGET);
    const cat = stores.categories.listCategories({ includeDeleted: false }).find((c) => c.name === 'Buts:Alimentation');
    // « maintenant » = décembre 2026 → janvier 2027 est futur : la chaîne calculée
    // prend le relais depuis l'anchor 2016-03 (snapshot 0) : 0 + 30000 + 35000.
    const view = budgetWithNow('2026-12').monthBudget('2027-01');
    const row = view.groups.flatMap((g) => g.categories).find((c) => c.categoryId === cat!.id);
    expect(row?.balanceMins).toBe(65000);
  });

  it('crée l\'enveloppe manquante si le Budget.csv en mentionne une absente du registre', () => {
    importService.importRegister(REGISTER);
    importService.importBudget(BUDGET);
    // "Buts:Epargne" n'existe pas dans le registre d'exemple : elle doit être créée.
    expect(stores.categories.listCategories({ includeDeleted: false }).some((c) => c.name === 'Buts:Epargne')).toBe(true);
  });
});