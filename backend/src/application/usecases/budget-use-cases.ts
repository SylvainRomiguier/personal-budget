/**
 * Cas d'usage — budget mensuel (UC-07, UC-08, UC-09).
 */
import type { Allocation } from '../../domain/entities.js';
import { InvalidInputError, NotFoundError } from '../../domain/errors.js';
import { isMins, type Mins } from '../../domain/value-objects/mins.js';
import { MonthPeriod } from '../../domain/value-objects/month-period.js';
import {
  buildMonthBudgetView,
  monthIncomeMins,
  readyToAssignMins,
  type MonthBudgetView,
} from '../../domain/services/budget-service.js';
import type {
  AllocationRepository,
  CategoryRepository,
  TransactionRepository,
} from '../ports/out.js';
import type { BudgetUseCases } from '../ports/in.js';

export class BudgetUseCasesImpl implements BudgetUseCases {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly categories: CategoryRepository,
    private readonly allocations: AllocationRepository,
  ) {}

  monthBudget(month: string): MonthBudgetView {
    const period = MonthPeriod.parse(month);
    return buildMonthBudgetView({
      period,
      transactions: this.transactions.list({}),
      allocations: this.allocations.listForMonth(period.key),
      categories: this.categories.listCategories({ includeDeleted: true }),
      groups: this.categories.listGroups({ includeDeleted:true }),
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