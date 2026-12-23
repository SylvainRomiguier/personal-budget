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

/** Mois civil courant (YYYY-MM, fuseau local) — borne « passé vs courant/future » par défaut. */
function systemCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export class BudgetUseCasesImpl implements BudgetUseCases {
  constructor(
    private readonly transactions: TransactionRepository,
    private readonly categories: CategoryRepository,
    private readonly allocations: AllocationRepository,
    private readonly accounts: AccountRepository,
    private readonly categoryBalances: CategoryBalanceRepository,
    /** Mois courant (injectable pour les tests) ; défaut : horloge système. */
    private readonly nowMonth: () => string = systemCurrentMonth,
  ) {}

  monthBudget(month: string): MonthBudgetView {
    const period = MonthPeriod.parse(month);
    // Règle YNAB4 (vérifiée cellule par cellule sur l'export) : un compte du budget
    // compte toutes ses lignes (sortie +, entrée −), un compte clôturé ne compte que
    // ses sorties, un compte hors-budget non clôturé jamais.
    const all = this.accounts.list({ includeClosed: true });
    const onBudget = new Set(all.filter((a) => a.onBudget).map((a) => a.id));
    const closed = new Set(all.filter((a) => a.closedAt !== null).map((a) => a.id));
    // Colonne SOLDE (règle utilisateur) : le snapshot YNAB4 importé est utilisé
    // tel quel pour les mois PASSÉS uniquement (< mois courant). Le mois courant
    // et au-delà utilisent la chaîne carry-over calculée, prolongée depuis le
    // dernier mois snapshot (dernier mois importé strictement avant le mois
    // courant) : balance(m) = chaîne(m) + (importé(anchor) − chaîne(anchor)).
    // Un export YNAB4 peut contenir des mois futurs planifiés : ils sont ignorés
    // pour l'affichage (le calcul prend le relais dès le mois courant).
    const currentKey = this.nowMonth();
    const isPast = period.key < currentKey;
    const importedBalances = isPast
      ? new Map(this.categoryBalances.listForMonth(period.key).map((b) => [b.categoryId, b.balanceMins]))
      : undefined;
    const allTransactions = this.transactions.list({});
    const allAllocations = this.allocations.listAll();
    const allBalances = this.categoryBalances.listAll();
    // Anchor = dernier mois importé strictement avant le mois courant (dernier mois
    // dont le snapshot YNAB4 fait foi).
    let anchor: string | null = null;
    for (const b of allBalances) {
      if (b.month < currentKey && (anchor === null || b.month > anchor)) anchor = b.month;
    }
    let carryOffset: Map<string, Mins> | undefined;
    if (!isPast && anchor !== null) {
      const computedAnchor = carryoverBalanceMins(
        allTransactions,
        allAllocations,
        anchor,
        { onBudgetAccountIds: onBudget, closedAccountIds: closed },
      );
      carryOffset = new Map();
      for (const b of allBalances) {
        if (b.month !== anchor) continue;
        carryOffset.set(b.categoryId, b.balanceMins - (computedAnchor.get(b.categoryId) ?? 0));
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