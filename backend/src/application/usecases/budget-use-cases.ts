/**
 * Cas d'usage — budget mensuel (UC-07, UC-08, UC-09).
 */
import { InvalidInputError, NotFoundError } from '../../domain/errors.js';
import { isMins, type Mins } from '../../domain/value-objects/mins.js';
import { MonthPeriod } from '../../domain/value-objects/month-period.js';
import {
  buildMonthBudgetView,
  carryoverBalanceMins,
  monthIncomeMins,
  readyToAssignMins,
  type MonthBudgetView,
} from '../../domain/services/budget-service.js';
import type {
  AccountRepository,
  AllocationRepository,
  CategoryBalanceRepository,
  CategoryRepository,
  TransactionRepository,
} from '../ports/out.js';
import type { BudgetUseCases } from '../ports/in.js';

export class BudgetUseCasesImpl implements BudgetUseCases {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly categories: CategoryRepository,
    private readonly allocations: AllocationRepository,
    private readonly accounts: AccountRepository,
    private readonly categoryBalances: CategoryBalanceRepository,
  ) {}

  monthBudget(month: string): MonthBudgetView {
    const period = MonthPeriod.parse(month);
    // Règle YNAB4 (vérifiée cellule par cellule sur l'export) : un compte du budget
    // compte toutes ses lignes (sortie +, entrée −), un compte clôturé ne compte que
    // ses sorties, un compte hors-budget non clôturé jamais.
    const all = this.accounts.list({ includeClosed: true });
    const onBudget = new Set(all.filter((a) => a.onBudget).map((a) => a.id));
    const closed = new Set(all.filter((a) => a.closedAt !== null).map((a) => a.id));
    // Colonne SOLDE = snapshot YNAB4 importé quand disponible (décision utilisateur),
    // sinon repli sur la chaîne carry-over calculée (mois hors export).
    const importedBalances = new Map(
      this.categoryBalances.listForMonth(period.key).map((b) => [b.categoryId, b.balanceMins]),
    );
    const allTransactions = this.transactions.list({});
    const allAllocations = this.allocations.listAll();
    // Mois postérieurs à la fenêtre exportée : on prolonge le carry-over depuis le
    // solde YNAB4 du dernier mois importé (offset = importé − calculé au dernier
    // mois importé), afin que la colonne SOLDE continue là où YNAB4 s'arrête.
    const allBalances = this.categoryBalances.listAll();
    let latestImported: string | null = null;
    for (const b of allBalances) {
      if (latestImported === null || b.month > latestImported) latestImported = b.month;
    }
    let carryOffset: Map<string, Mins> | undefined;
    if (latestImported !== null && latestImported < period.key) {
      const computedLatest = carryoverBalanceMins(
        allTransactions,
        allAllocations,
        latestImported,
        { onBudgetAccountIds: onBudget, closedAccountIds: closed },
      );
      carryOffset = new Map();
      for (const b of allBalances) {
        if (b.month !== latestImported) continue;
        carryOffset.set(b.categoryId, b.balanceMins - (computedLatest.get(b.categoryId) ?? 0));
      }
    }
    return buildMonthBudgetView({
      period,
      transactions: allTransactions,
      allocations: allAllocations,
      categories: this.categories.listCategories({ includeDeleted: true }),
      groups: this.categories.listGroups({ includeDeleted:true }),
      classification: { onBudgetAccountIds: onBudget, closedAccountIds: closed },
      importedBalances,
      carryOffset,
    });
  }

  readyToAssign(month: string): { month: string; incomeMins: Mins; allocatedMins: Mins; readyToAssignMins: Mins } {
    const period = MonthPeriod.parse(month);
    const incomeMins = monthIncomeMins(this.transactions.list({}), period);
    const allocatedMins = this.allocations
      .listForMonth(period.key)
      .reduce((sum, a) => sum + a.allocatedMins, 0);
    return {
      month: period.key,
      incomeMins,
      allocatedMins,
      readyToAssignMins: readyToAssignMins(incomeMins, allocatedMins),
    };
  }

  setMonthAllocations(month: string, allocations: ReadonlyArray<{ categoryId: string; allocatedMins: Mins }>): void {
    const period = MonthPeriod.parse(month);
    // FR-15 / A8 : chaque enveloppe référencée doit exister et être active, sinon 404.
    for (const a of allocations) {
      const category = this.categories.findCategoryById(a.categoryId);
      if (!category || category.deletedAt !== null) {
        throw new NotFoundError('Enveloppe', a.categoryId);
      }
      if (!isMins(a.allocatedMins)) {
        throw new InvalidInputError('allocated_mins doit être un entier');
      }
    }
    this.allocations.replaceForMonth(period.key, allocations);
  }
}