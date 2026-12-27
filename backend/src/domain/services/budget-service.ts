/**
 * Service domaine : règles du budget mensuel (pur, testable sans IO).
 * FR-06 (solde compte), FR-17 (vue budget), FR-18 (Ready to Assign).
 */
import type { Account, Allocation, Category, CategoryGroup, SplitLine, Transaction } from '../entities.js';
import type { Mins } from '../value-objects/mins.js';
import { contributionToBalance } from '../value-objects/mins.js';
import { MonthPeriod } from '../value-objects/month-period.js';

/** Somme des revenus (positifs) du mois civil. */
export function monthIncomeMins(transactions: readonly Transaction[], period: MonthPeriod): Mins {
  return transactions
    .filter((t) => t.deletedAt === null && t.type === 'income' && period.contains(t.date))
    .reduce((sum, t) => sum + t.amountMins, 0);
}

/**
 * Dépenses nettes par enveloppe pour le mois civil, règle YNAB4 vérifiée sur
 * l'export (Budget.csv) : chaque ligne du registre compte selon le compte où elle
 * apparaît. Un transfert y existe en DEUX lignes (sortie côté source, entrée côté
 * destination) ; notre modèle n'en garde qu'une, donc la contribution d'un
 * transfert est : (+|montant| si la source est comptée) + (−|montant| si la
 * destination est comptée), où « compté » = on-budget ou clôturé. Un revenu
 * catégorisé compte en entrée ; une dépense en sortie. Les comptes hors-budget
 * (non clôturés) n'y contribuent jamais. Par défaut aucun compte exclu.
 */
export interface SpentClassification {
  onBudgetAccountIds: ReadonlySet<string> | null; // null : tout compte est du budget
  closedAccountIds: ReadonlySet<string> | null; // null : aucun compte clôturé
}

export function spentByCategoryMins(
  transactions: readonly Transaction[],
  period: MonthPeriod,
  classification: SpentClassification | null = null,
): Map<string, Mins> {
  const spent = new Map<string, Mins>();
  for (const t of transactions) {
    if (t.deletedAt !== null || t.categoryId === null) continue;
    if (!period.contains(t.date)) continue;
    const net = netSpentMins(t, classification);
    if (net !== 0) spent.set(t.categoryId, (spent.get(t.categoryId) ?? 0) + net);
  }
  return spent;
}

/**
 * Contribution d'une transaction au Outflows de son enveloppe — règle YNAB4
 * vérifiée cellule par cellule sur l'export (6071/6072) : une ligne du registre
 * compte selon le compte où elle apparaît ; un compte du budget compte toutes ses
 * lignes (sortie +, entrée −), un compte clôturé ne compte que ses SORTIES, un
 * compte hors-budget non clôturé jamais. Un transfert existe dans YNAB4 en deux
 * lignes (sortie côté source, entrée côté destination) ; notre modèle n'en a qu'une,
 * donc : (+|montant| si la source est comptée comme sortie) + (−|montant| si la
 * destination est du budget).
 */
function netSpentMins(t: Transaction, c: SpentClassification | null): Mins {
  const on = (id: string | null): boolean =>
    id !== null && (c === null || c.onBudgetAccountIds === null || c.onBudgetAccountIds.has(id));
  const closed = (id: string | null): boolean =>
    id !== null && c !== null && c.closedAccountIds !== null && c.closedAccountIds.has(id);
  if (t.type === 'transfer') {
    // ligne « sortie » (source) comptée si on-budget ou clôturée ; ligne « entrée » (destination) comptée si on-budget seulement.
    return (on(t.accountId) || closed(t.accountId) ? Math.abs(t.amountMins) : 0) + (on(t.transferAccountId) ? -Math.abs(t.amountMins) : 0);
  }
  const counted = t.type === 'income' ? on(t.accountId) : on(t.accountId) || closed(t.accountId);
  if (!counted) return 0;
  return t.type === 'income' ? -Math.abs(t.amountMins) : Math.abs(t.amountMins);
}

/** Indexe les sous-lignes d'éclats par transaction parente. */
export function indexSplits(splits: readonly SplitLine[] | null | undefined): Map<string, SplitLine[]> {
  const byTx = new Map<string, SplitLine[]>();
  for (const s of splits ?? []) {
    const lines = byTx.get(s.transactionId);
    if (lines) lines.push(s);
    else byTx.set(s.transactionId, [s]);
  }
  return byTx;
}

/**
 * Lignes utilisées par les agrégations dépendant des catégories : une transaction
 * éclatée est remplacée par ses sous-lignes (chacune portant compte/date/type de la
 * parente), les parents non éclatés sont conservés tels quels (SPEC.md v2.0 §6.1).
 * Les soldes de comptes utilisent toujours la ligne parente (accountBalanceMins) :
 * un éclat reste une seule ligne au registre (règle B1 inchangée).
 */
export function allocationRows(
  transactions: readonly Transaction[],
  splitsByTransaction: Map<string, SplitLine[]>,
): Transaction[] {
  const rows: Transaction[] = [];
  for (const t of transactions) {
    const lines = splitsByTransaction.get(t.id);
    if (!lines || lines.length === 0) {
      rows.push(t);
      continue;
    }
    for (const l of lines) {
      rows.push({
        id: l.id,
        accountId: t.accountId,
        categoryId: l.categoryId,
        transferAccountId: l.transferAccountId ?? t.transferAccountId,
        date: t.date,
        amountMins: l.amountMins,
        type: t.type,
        note: null,
        payee: l.payee,
        source: t.source,
        cleared: t.cleared,
        reconciled: t.reconciled,
        deletedAt: t.deletedAt,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      });
    }
  }
  return rows;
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
  classification: SpentClassification | null = null,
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

  // Plancher global de la chaîne : premier mois d'allocation (aligné YNAB4,
  // dont la colonne Balance cumule depuis le premier mois du fichier).
  let floorIdx = Number.POSITIVE_INFINITY;
  for (const a of allocations) {
    const idx = monthIndex(a.month);
    if (idx < floorIdx) floorIdx = idx;
  }

  const spentByIdx = new Map<string, Map<number, Mins>>();
  for (const t of transactions) {
    if (t.deletedAt !== null || t.categoryId === null) continue;
    const idx = monthIndex(t.date.slice(0, 7));
    if (idx > targetIdx) continue;
    const net = netSpentMins(t, classification);
    const byIdx = spentByIdx.get(t.categoryId) ?? new Map<number, Mins>();
    byIdx.set(idx, (byIdx.get(idx) ?? 0) + net);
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
    if (Number.isFinite(floorIdx)) first = Math.max(first, floorIdx);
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
  /**
   * Revenus « façon YNAB4 » : enveloppes Income:Available this/next month.
   * « Income for [M] » de l'en-tête = this(M) + next(M−1) (déplacement de revenus
   * d'un mois à l'autre via ces enveloppes, cf. export YNAB4).
   */
  incomeThisMins: Mins;
  incomeNextMins: Mins;
  /** Transactions dépensières sans enveloppe sur un compte du budget (avertissement utilisateur). */
  uncategorizedCount: number;
  groups: MonthBudgetGroupView[];
}

export interface MonthBudgetInput {
  period: MonthPeriod;
  transactions: readonly Transaction[];
  /** Historique complet des allocations (tous mois) — pour la chaîne Solde (FR-3). */
  allocations: readonly Allocation[];
  categories: readonly Category[];
  groups: readonly CategoryGroup[];
  /** Classification des comptes pour la règle Outflows YNAB4. */
  classification?: SpentClassification | null;
  /**
   * Soldes YNAB4 importés (colonne « Category Balance » de l'export Budget) par
   * enveloppe. Quand présent, la colonne SOLDE affiche ces valeurs à l'identique
   * (décision utilisateur) ; sinon repli sur la chaîne carry-over calculée.
   */
  importedBalances?: Map<string, Mins> | null;
  /**
   * Décalage par enveloppe pour prolonger le carry-over YNAB4 au-delà du dernier
   * mois importé : balance(m) = chaîne calculée(m) + offset. Utilisé pour les mois
   * postérieurs à la fenêtre exportée, afin que la colonne SOLDE continue depuis
   * le solde YNAB4 du dernier mois importé (résets historiques inclus).
   */
  carryOffset?: Map<string, Mins> | null;
  /** Sous-lignes d'éclats (toutes transactions) — les agrégations par catégorie utilisent les sous-lignes. */
  splits?: readonly SplitLine[] | null;
}

/**
 * Construit la vue budget d'un mois civil (FR-17).
 * Règle d'affichage (hypothèse A7) : une enveloppe soft-supprimée n'apparaît
 * que si elle a eu une activité (allocation ou dépense) dans le mois, marquée deleted: true.
 * Les enveloppes actives apparaissent toutes, même vides.
 */
export function buildMonthBudgetView(input: MonthBudgetInput): MonthBudgetView {
  const { period, transactions, allocations, categories, groups } = input;
  // Agrégations par catégorie : les parents éclatés sont remplacés par leurs
  // sous-lignes (SPEC.md v2.0 §6.1) ; les parents non éclatés restent tels quels.
  const rows = allocationRows(transactions, indexSplits(input.splits));
  const spent = spentByCategoryMins(rows, period, input.classification ?? null);
  const allocated = new Map<string, Mins>();
  for (const a of allocations) {
    if (a.month !== period.key) continue;
    allocated.set(a.categoryId, (allocated.get(a.categoryId) ?? 0) + a.allocatedMins);
  }
  const balance = carryoverBalanceMins(rows, allocations, period.key, input.classification ?? null);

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
      balanceMins: input.importedBalances?.get(c.id) ?? (balance.get(c.id) ?? 0) + (input.carryOffset?.get(c.id) ?? 0),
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

  const incomeMins = monthIncomeMins(rows, period);
  const { incomeThisMins, incomeNextMins } = envelopeIncomeMins(rows, period, categories);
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
    uncategorizedCount: countUncategorized(rows, input.classification ?? null),
    incomeThisMins,
    incomeNextMins,
    groups: groupViews,
  };
}

/** Enveloppes « Income » de YNAB4 (déplacement de revenus entre mois). */
const INCOME_THIS_ENV = 'Income:Available this month';
const INCOME_NEXT_ENV = 'Income:Available next month';

/**
 * Σ des revenus catégorisés dans chaque enveloppe Income, pour le mois donné.
 * Règle YNAB4 vérifiée sur l'export : « Income for [M] » compte TOUTES les lignes
 * ENTRANTES catégorisées dans une enveloppe Income, y compris les transferts entre
 * comptes (ex. Livret A → compte courant catégorisé « Available this month »). Notre
 * modèle fusionne chaque paire miroire en un seul mouvement de type « transfer » en
 * conservant le côté catégorisé : ces lignes comptent donc aussi comme revenu.
 */
export function envelopeIncomeMins(
  transactions: readonly Transaction[],
  period: MonthPeriod,
  categories: readonly { id: string; name: string }[],
): { incomeThisMins: Mins; incomeNextMins: Mins } {
  const byName = new Map(categories.map((c) => [c.name, c.id]));
  const thisId = byName.get(INCOME_THIS_ENV);
  const nextId = byName.get(INCOME_NEXT_ENV);
  let incomeThisMins: Mins = 0;
  let incomeNextMins: Mins = 0;
  for (const t of transactions) {
    if (t.deletedAt !== null || t.type === 'expense' || !period.contains(t.date)) continue;
    if (t.categoryId !== null && t.categoryId === thisId) incomeThisMins += t.amountMins;
    else if (t.categoryId !== null && t.categoryId === nextId) incomeNextMins += t.amountMins;
  }
  return { incomeThisMins, incomeNextMins };
}

/** Nombre de dépenses sans enveloppe sur un compte du budget (règle FR-10). */
function countUncategorized(transactions: readonly Transaction[], c: SpentClassification | null): number {
  const on = (id: string): boolean =>
    c === null || c.onBudgetAccountIds === null || c.onBudgetAccountIds.has(id);
  return transactions.filter(
    (t) => t.deletedAt === null && t.type === 'expense' && t.categoryId === null && on(t.accountId),
  ).length;
}