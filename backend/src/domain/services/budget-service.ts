/**
 * Service domaine : règles du budget mensuel (pur, testable sans IO).
 * FR-06 (solde compte), FR-17 (vue budget), FR-18 (Ready to Assign).
 */
import type { Account, Allocation, Category, CategoryGroup, Transaction } from '../entities.js';
import type { Mins } from '../value-objects/mins.js';
import { contributionToBalance } from '../value-objects/mins.js';
import { MonthPeriod } from '../value-objects/month-period.js';

/** Somme des revenus (positifs) du mois civil. */
export function monthIncomeMins(transactions: readonly Transaction[], period: MonthPeriod): Mins {
  return transactions
    .filter((t) => t.deletedAt === null && t.type === 'income' && period.contains(t.date))
    .reduce((sum, t) => sum + t.amountMins, 0);
}

/** Dépenses (en valeur absolue, positives) par enveloppe pour le mois civil. */
export function spentByCategoryMins(
  transactions: readonly Transaction[],
  period: MonthPeriod,
): Map<string, Mins> {
  const spent = new Map<string, Mins>();
  for (const t of transactions) {
    if (t.deletedAt !== null || t.type !== 'expense' || t.categoryId === null) continue;
    if (!period.contains(t.date)) continue;
    spent.set(t.categoryId, (spent.get(t.categoryId) ?? 0) + Math.abs(t.amountMins));
  }
  return spent;
}

/** Index absolu d'un mois YYYY-MM (year*12 + month−1), pour chaîner les mois civils. */
function monthIndex(key: string): number {
  return Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1;
}

/**
 * Solde carry-over YNAB (FR-3) : balance(m) = balance(m−1) + allocated(m) − spent(m),
 * chaîné depuis le premier mois d'activité de l'enveloppe (0 avant).
 * Pur : aucune IO.
 */
export function carryoverBalanceMins(
  transactions: readonly Transaction[],
  allocations: readonly Allocation[],
  targetMonth: string,
): Map<string, Mins> {
  const targetIdx = monthIndex(targetMonth);

  const allocByIdx = new Map<string, Map<number, Mins>>();
  for (const a of allocations) {
    const idx = monthIndex(a.month);
    if (idx > targetIdx) continue;
    const byIdx = allocByIdx.get(a.categoryId) ?? new Map<number, Mins>();
    byIdx.set(idx, (byIdx.get(idx) ?? 0) + a.allocatedMins);
    allocByIdx.set(a.categoryId, byIdx);
  }

  const spentByIdx = new Map<string, Map<number, Mins>>();
  for (const t of transactions) {
    if (t.deletedAt !== null || t.type !== 'expense' || t.categoryId === null) continue;
    const idx = monthIndex(t.date.slice(0, 7));
    if (idx > targetIdx) continue;
    const byIdx = spentByIdx.get(t.categoryId) ?? new Map<number, Mins>();
    byIdx.set(idx, (byIdx.get(idx) ?? 0) + Math.abs(t.amountMins));
    spentByIdx.set(t.categoryId, byIdx);
  }

  const result = new Map<string, Mins>();
  const catIds = new Set<string>([...allocByIdx.keys(), ...spentByIdx.keys()]);
  for (const catId of catIds) {
    const alloc = allocByIdx.get(catId);
    const spent = spentByIdx.get(catId);
    let first = Number.POSITIVE_INFINITY;
    if (alloc) for (const idx of alloc.keys()) first = Math.min(first, idx);
    if (spent) for (const idx of spent.keys()) first = Math.min(first, idx);
    let balance = 0;
    for (let idx = first; idx <= targetIdx; idx++) {
      balance += (alloc?.get(idx) ?? 0) - (spent?.get(idx) ?? 0);
    }
    result.set(catId, balance);
  }
  return result;
}

/** Ready to Assign = revenus du mois − total alloué (peut être négatif, FR-18). */
export function readyToAssignMins(incomeMins: Mins, allocatedMins: Mins): Mins {
  return incomeMins - allocatedMins;
}

/** Solde d'un compte = solde initial + Σ contributions signées (FR-06). */
export function accountBalanceMins(account: Account, transactions: readonly Transaction[]): Mins {
  return transactions
    .filter((t) => t.deletedAt === null)
    .reduce((sum, t) => sum + contributionToBalance(t, account.id), account.openingBalanceMins);
}

export interface MonthBudgetCategoryView {
  categoryId: string;
  name: string;
  allocatedMins: Mins;
  spentMins: Mins;
  remainingMins: Mins;
  /** Solde carry-over chaîné depuis le premier mois d'activité (FR-3). */
  balanceMins: Mins;
  deleted: boolean;
}

export interface MonthBudgetGroupView {
  groupId: string;
  name: string;
  categories: MonthBudgetCategoryView[];
}

export interface MonthBudgetView {
  month: string;
  totals: {
    incomeMins: Mins;
    allocatedMins: Mins;
    readyToAssignMins: Mins;
  };
  groups: MonthBudgetGroupView[];
}

export interface MonthBudgetInput {
  period: MonthPeriod;
  transactions: readonly Transaction[];
  /** Historique complet des allocations (tous mois) — pour la chaîne Solde (FR-3). */
  allocations: readonly Allocation[];
  categories: readonly Category[];
  groups: readonly CategoryGroup[];
}

/**
 * Construit la vue budget d'un mois civil (FR-17).
 * Règle d'affichage (hypothèse A7) : une enveloppe soft-supprimée n'apparaît
 * que si elle a eu une activité (allocation ou dépense) dans le mois, marquée deleted: true.
 * Les enveloppes actives apparaissent toutes, même vides.
 */
export function buildMonthBudgetView(input: MonthBudgetInput): MonthBudgetView {
  const { period, transactions, allocations, categories, groups } = input;
  const spent = spentByCategoryMins(transactions, period);
  const allocated = new Map<string, Mins>();
  for (const a of allocations) {
    if (a.month !== period.key) continue;
    allocated.set(a.categoryId, (allocated.get(a.categoryId) ?? 0) + a.allocatedMins);
  }
  const balance = carryoverBalanceMins(transactions, allocations, period.key);

  const groupsById = new Map(groups.map((g) => [g.id, g]));
  const byGroup = new Map<string, MonthBudgetCategoryView[]>();

  for (const c of categories) {
    const hasActivity = spent.has(c.id) || allocated.has(c.id);
    const isDeleted = c.deletedAt !== null;
    // Actives : toujours visibles. Soft-supprimées : seulement si activité dans le mois (A7).
    if (isDeleted && !hasActivity) continue;

    const view: MonthBudgetCategoryView = {
      categoryId: c.id,
      name: c.name,
      allocatedMins: allocated.get(c.id) ?? 0,
      spentMins: spent.get(c.id) ?? 0,
      remainingMins: (allocated.get(c.id) ?? 0) - (spent.get(c.id) ?? 0),
      balanceMins: balance.get(c.id) ?? 0,
      deleted: isDeleted,
    };
    const list = byGroup.get(c.groupId) ?? [];
    list.push(view);
    byGroup.set(c.groupId, list);
  }

  const groupViews: MonthBudgetGroupView[] = [];
  for (const [groupId, cats] of byGroup) {
    cats.sort((a, b) => a.categoryId.localeCompare(b.categoryId));
    groupViews.push({
      groupId,
      name: groupsById.get(groupId)?.name ?? '',
      categories: cats,
    });
  }
  groupViews.sort((a, b) => a.groupId.localeCompare(b.groupId));

  const incomeMins = monthIncomeMins(transactions, period);
  const totalAllocated = allocations
    .filter((a) => a.month === period.key)
    .reduce((sum, a) => sum + a.allocatedMins, 0);

  return {
    month: period.key,
    totals: {
      incomeMins,
      allocatedMins: totalAllocated,
      readyToAssignMins: readyToAssignMins(incomeMins, totalAllocated),
    },
    groups: groupViews,
  };
}