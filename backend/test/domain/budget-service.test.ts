import { describe, it, expect } from 'vitest';
import {
  monthIncomeMins,
  envelopeIncomeMins,
  spentByCategoryMins,
  readyToAssignMins,
  accountBalanceMins,
  buildMonthBudgetView,
  carryoverBalanceMins,
} from '../../src/domain/services/budget-service.js';
import { MonthPeriod } from '../../src/domain/value-objects/month-period.js';
import type { Account, Allocation, Category, CategoryGroup, Transaction } from '../../src/domain/entities.js';

const period = MonthPeriod.parse('2026-03');

function tx(over: Partial<Transaction>): Transaction {
  return {
    id: Math.random().toString(36).slice(2),
    accountId: 'acc1',
    categoryId: null,
    transferAccountId: null,
    date: '2026-03-10',
    amountMins: 0,
    type: 'expense',
    note: null,
    payee: null,
    source: 'manual',
    cleared: true,
    reconciled: false,
    deletedAt: null,
    createdAt: '2026-03-10T00:00:00.000Z',
    updatedAt: '2026-03-10T00:00:00.000Z',
    ...over,
  };
}

describe('BudgetService — revenus, dépenses, RTA (FR-17/18)', () => {
  it('monthIncomeMins ne compte que les revenus non supprimés du mois', () => {
    const transactions = [
      tx({ type: 'income', amountMins: 200000, date: '2026-03-01' }),
      tx({ type: 'income', amountMins: 50000, date: '2026-03-31' }),
      tx({ type: 'income', amountMins: 99999, date: '2026-04-01' }), // autre mois
      tx({ type: 'income', amountMins: 77777, date: '2026-03-15', deletedAt: '2026-03-16T00:00:00.000Z' }), // supprimée
      tx({ type: 'expense', amountMins: -1000, date: '2026-03-10' }),
    ];
    expect(monthIncomeMins(transactions, period)).toBe(250000);
  });

  it('envelopeIncomeMins : revenus catégorisés Income this/next ; non catégorisé et dépense exclus', () => {
    const categories = [
      { id: 'inc-this', name: 'Income:Available this month' },
      { id: 'inc-next', name: 'Income:Available next month' },
      { id: 'cat1', name: 'Courses' },
    ];
    const transactions = [
      tx({ type: 'income', amountMins: 100000, categoryId: 'inc-this', date: '2026-03-10' }),
      tx({ type: 'income', amountMins: 20000, categoryId: 'inc-next', date: '2026-03-10' }),
      tx({ type: 'income', amountMins: 99999, categoryId: null, date: '2026-03-10' }), // non catégorisé : exclu
      tx({ type: 'income', amountMins: 88888, categoryId: 'cat1', date: '2026-03-10' }), // autre enveloppe : exclu
      tx({ type: 'expense', amountMins: -5000, categoryId: 'inc-this', date: '2026-03-10' }), // dépense : exclue
      tx({ type: 'income', amountMins: 77777, categoryId: 'inc-this', date: '2026-04-01' }), // autre mois
      tx({ type: 'income', amountMins: 66666, categoryId: 'inc-this', date: '2026-03-10', deletedAt: 'x' }),
    ];
    expect(envelopeIncomeMins(transactions, period, categories)).toEqual({ incomeThisMins: 100000, incomeNextMins: 20000 });
  });

  it('envelopeIncomeMins : transfert catégorisé dans une enveloppe Income compte comme revenu', () => {
    const categories = [{ id: 'inc-this', name: 'Income:Available this month' }];
    const transactions = [tx({ type: 'transfer', amountMins: 30000, categoryId: 'inc-this', date: '2026-03-10' })];
    expect(envelopeIncomeMins(transactions, period, categories)).toEqual({ incomeThisMins: 30000, incomeNextMins: 0 });
  });

  it('spentByCategoryMins agrège les dépenses du mois par enveloppe (valeur absolue)', () => {
    const transactions = [
      tx({ type: 'expense', amountMins: -1234, categoryId: 'cat1', date: '2026-03-05' }),
      tx({ type: 'expense', amountMins: -500, categoryId: 'cat1', date: '2026-03-20' }),
      tx({ type: 'expense', amountMins: -700, categoryId: 'cat2', date: '2026-03-20' }),
      tx({ type: 'expense', amountMins: -9999, categoryId: 'cat1', date: '2026-02-28' }), // hors mois
      tx({ type: 'expense', amountMins: -9999, categoryId: 'cat1', date: '2026-03-10', deletedAt: 'x' }), // supprimée
    ];
    const spent = spentByCategoryMins(transactions, period);
    expect(spent.get('cat1')).toBe(1734);
    expect(spent.get('cat2')).toBe(700);
    expect(spent.has('cat3')).toBe(false);
  });

  it('spentByCategoryMins : règle YNAB4 — seuls les comptes du budget comptent ; transferts : source +, destination −', () => {
    const transactions = [
      tx({ type: 'expense', amountMins: -19600, categoryId: 'cat1', date: '2026-03-05' }),
      tx({ type: 'income', amountMins: 7300, categoryId: 'cat1', date: '2026-03-06' }), // entrée catégorisée : retire aux Outflows
      tx({ type: 'transfer', amountMins: 50000, categoryId: 'cat1', accountId: 'acc1' }), // virement dont la source est du budget : + côté source
      tx({ type: 'transfer', amountMins: 1000, categoryId: 'cat1', accountId: 'acc1', transferAccountId: 'accOn' }), // destination du budget : −
      tx({ type: 'expense', amountMins: -4200, categoryId: 'cat1', accountId: 'accOff' }), // hors-budget : jamais compté
    ];
    // Classification YNAB4 : acc1 du budget ; accClôturé clôturé (sorties comptées,
    // entrées non) ; accOff hors-budget non clôturé (jamais).
    const classification = { onBudgetAccountIds: new Set(['acc1']), closedAccountIds: new Set(['accClôturé']) };
    const withClosed = [
      ...transactions,
      tx({ type: 'expense', amountMins: -700, categoryId: 'cat1', accountId: 'accClôturé' }),
      tx({ type: 'income', amountMins: 900, categoryId: 'cat1', accountId: 'accClôturé' }), // clôturé : entrée non comptée
      tx({ type: 'expense', amountMins: -300, categoryId: 'cat1', accountId: 'accOff' }), // hors-budget : jamais compté
    ];
    expect(spentByCategoryMins(withClosed, period, classification)).toBeInstanceOf(Map);
    expect(spentByCategoryMins(withClosed, period, classification).get('cat1')).toBe(19600 - 7300 + 50000 + 1000 + 700);
    // Sans classification, tout compte contribue (défaut) : le virement acc1→accOff se nette à 0.
    expect(spentByCategoryMins(transactions, period).get('cat1')).toBe(19600 - 7300 + 50000 + 4200);
  });

  it('spentByCategoryMins : transfert on-budget → hors-budget catégorisé = +montant (exemple « But: Epargne », SPEC-transfer-envelope TE-5)', () => {
    // LCL - compte courant (acc1, du budget) → Livret A (accOff, hors-budget) avec enveloppe :
    // la sortie source compte, la destination hors-budget jamais → +|montant| en Outflows.
    const transactions = [
      tx({ type: 'transfer', amountMins: 50000, categoryId: 'epargne', accountId: 'acc1', transferAccountId: 'accOff', date: '2026-03-15' }),
    ];
    const classification = { onBudgetAccountIds: new Set(['acc1']), closedAccountIds: new Set<string>() };
    expect(spentByCategoryMins(transactions, period, classification).get('epargne')).toBe(50000);
  });

  it('carryoverBalanceMins : la chaîne Solde démarre au premier mois d\'allocation (plancher global YNAB4)', () => {
    const transactions = [
      tx({ type: 'expense', amountMins: -50000, categoryId: 'cat1', date: '2014-02-10' }), // antérieur au plancher
      tx({ type: 'expense', amountMins: -50000, categoryId: 'cat1', date: '2016-03-10' }),
      tx({ type: 'expense', amountMins: -50000, categoryId: 'cat1', date: '2016-04-10' }),
    ];
    const allocations: Allocation[] = [{ id: 'a1', categoryId: 'cat1', month: '2016-03', allocatedMins: 50000 }];
    // balance(2016-04) = (50000 − 50000) + (0 − 50000) = −50000 : 2014 ignoré (plancher = 2016-03).
    expect(carryoverBalanceMins(transactions, allocations, '2016-04')).toEqual(new Map([['cat1', -50000]]));
    // Sans allocation, la chaîne démarre à la première activité (comportement historique).
    expect(carryoverBalanceMins(transactions, [], '2016-04')).toEqual(new Map([['cat1', -150000]]));
  });

  it('readyToAssignMins = revenus − alloué, peut être négatif (FR-18)', () => {
    expect(readyToAssignMins(100000, 60000)).toBe(40000);
    expect(readyToAssignMins(50000, 80000)).toBe(-30000);
    expect(readyToAssignMins(0, 0)).toBe(0);
  });

  it('accountBalanceMins = solde initial + Σ contributions (FR-06)', () => {
    const account: Account = { id: 'acc1', name: 'Courant', openingBalanceMins: 10000, position: 0, onBudget: true, bankId: null, closedAt: null };
    const transactions = [
      tx({ type: 'expense', amountMins: -2500, accountId: 'acc1' }),
      tx({ type: 'income', amountMins: 5000, accountId: 'acc1' }),
      tx({ type: 'transfer', amountMins: 3000, accountId: 'acc1', transferAccountId: 'acc2' }),
      tx({ type: 'transfer', amountMins: 800, accountId: 'acc2', transferAccountId: 'acc1' }),
      tx({ type: 'expense', amountMins: -99999, accountId: 'acc2' }), // autre compte
      tx({ type: 'expense', amountMins: -99999, accountId: 'acc1', deletedAt: 'x' }), // supprimée
    ];
    expect(accountBalanceMins(account, transactions)).toBe(10000 - 2500 + 5000 - 3000 + 800);
  });

  it('buildMonthBudgetView : remaining = alloué − dépensé, RTA correct (FR-17)', () => {
    const categories: Category[] = [
      { id: 'cat1', groupId: 'grp1', name: 'Courses', position: 0, deletedAt: null },
      { id: 'cat2', groupId: 'grp1', name: 'Loisirs', position: 1, deletedAt: null },
    ];
    const groups: CategoryGroup[] = [{ id: 'grp1', name: 'Vie courante', position: 0, deletedAt: null }];
    const allocations: Allocation[] = [
      { id: 'a1', categoryId: 'cat1', month: '2026-03', allocatedMins: 40000 },
      { id: 'a2', categoryId: 'cat2', month: '2026-03', allocatedMins: 10000 },
    ];
    const transactions = [
      tx({ type: 'income', amountMins: 60000, date: '2026-03-01' }),
      tx({ type: 'expense', amountMins: -15000, categoryId: 'cat1', date: '2026-03-05' }),
    ];
    const view = buildMonthBudgetView({ period, transactions, allocations, categories, groups });
    expect(view.month).toBe('2026-03');
    expect(view.totals).toEqual({ incomeMins: 60000, allocatedMins: 50000, readyToAssignMins: 10000 });
    expect(view.groups).toHaveLength(1);
    const cats = view.groups[0]!.categories;
    expect(cats.find((c) => c.categoryId === 'cat1')).toMatchObject({ allocatedMins: 40000, spentMins: 15000, remainingMins: 25000, deleted: false });
    expect(cats.find((c) => c.categoryId === 'cat2')).toMatchObject({ allocatedMins: 10000, spentMins: 0, remainingMins: 10000 });
  });

  it('buildMonthBudgetView : enveloppe soft-supprimée visible seulement si activité (A7)', () => {
    const categories: Category[] = [
      { id: 'catGone', groupId: 'grp1', name: 'Supprimée avec activité', position: 0, deletedAt: '2026-03-15T00:00:00.000Z' },
      { id: 'catInactive', groupId: 'grp1', name: 'Supprimée sans activité', position: 1, deletedAt: '2026-03-15T00:00:00.000Z' },
      { id: 'catActive', groupId: 'grp1', name: 'Active', position: 2, deletedAt: null },
    ];
    const groups: CategoryGroup[] = [{ id: 'grp1', name: 'G', position: 0, deletedAt: null }];
    const transactions = [
      tx({ type: 'expense', amountMins: -100, categoryId: 'catGone', date: '2026-03-05' }),
    ];
    const view = buildMonthBudgetView({ period, transactions, allocations: [], categories, groups });
    const cats = view.groups[0]!.categories;
    expect(cats.map((c) => c.categoryId).sort()).toEqual(['catActive', 'catGone']);
    expect(cats.find((c) => c.categoryId === 'catGone')?.deleted).toBe(true);
  });
});

describe('BudgetService — Solde carry-over chaîné (FR-3, OQ-1)', () => {
  const allocations: Allocation[] = [
    { id: 'a1', categoryId: 'cat1', month: '2026-01', allocatedMins: 20000 },
    { id: 'a2', categoryId: 'cat1', month: '2026-02', allocatedMins: 20000 },
    { id: 'a3', categoryId: 'cat1', month: '2026-03', allocatedMins: 10000 },
    { id: 'a4', categoryId: 'cat2', month: '2026-04', allocatedMins: 5000 }, // après cible : ignorée
  ];
  const transactions = [
    tx({ type: 'expense', amountMins: -10000, categoryId: 'cat1', date: '2026-01-15' }),
    tx({ type: 'expense', amountMins: -5000, categoryId: 'cat1', date: '2026-03-10' }),
    tx({ type: 'expense', amountMins: -777, categoryId: 'cat2', date: '2026-02-10' }),
  ];

  it('chaîne balance(m) = balance(m−1) + allocated(m) − spent(m) depuis le premier mois d\'activité', () => {
    const map = carryoverBalanceMins(transactions, allocations, '2026-03');
    // cat1 : jan 20000−10000=10000 ; feb +20000 → 30000 ; mar 10000−5000 → 35000
    expect(map.get('cat1')).toBe(35000);
    // cat2 : première activité feb (dépense seule) → 0−777, puis inchangé en mar
    expect(map.get('cat2')).toBe(-777);
  });

  it('ignore les dépenses soft-supprimées et les mois après la cible', () => {
    const txs = [
      tx({ type: 'expense', amountMins: -99999, categoryId: 'cat1', date: '2026-02-10', deletedAt: 'x' }),
      tx({ type: 'expense', amountMins: -1000, categoryId: 'cat1', date: '2026-05-10' }), // après cible
    ];
    const map = carryoverBalanceMins(txs, [], '2026-03');
    expect(map.get('cat1')).toBeUndefined(); // aucune activité ≤ cible
  });

  it('buildMonthBudgetView expose balanceMins chaîné par enveloppe', () => {
    const categories: Category[] = [
      { id: 'cat1', groupId: 'grp1', name: 'Courses', position: 0, deletedAt: null },
    ];
    const groups: CategoryGroup[] = [{ id: 'grp1', name: 'G', position: 0, deletedAt: null }];
    const view = buildMonthBudgetView({ period: MonthPeriod.parse('2026-03'), transactions, allocations, categories, groups });
    expect(view.groups[0]!.categories[0]).toMatchObject({ balanceMins: 35000 });
  });

  it('buildMonthBudgetView : importedBalances remplace la colonne SOLDE (snapshot YNAB4)', () => {
    const categories: Category[] = [
      { id: 'cat1', groupId: 'grp1', name: 'Courses', position: 0, deletedAt: null },
    ];
    const groups: CategoryGroup[] = [{ id: 'grp1', name: 'G', position: 0, deletedAt: null }];
    const view = buildMonthBudgetView({
      period: MonthPeriod.parse('2026-03'),
      transactions,
      allocations,
      categories,
      groups,
      importedBalances: new Map([['cat1', 424200]]),
    });
    expect(view.groups[0]!.categories[0]).toMatchObject({ balanceMins: 424200 });
  });

  it('carryOffset prolonge le carry-over au-delà de la fenêtre importée', () => {
    const categories: Category[] = [
      { id: 'cat1', groupId: 'grp1', name: 'Courses', position: 0, deletedAt: null },
    ];
    const groups: CategoryGroup[] = [{ id: 'grp1', name: 'G', position: 0, deletedAt: null }];
    const txs = [tx({ type: 'expense', amountMins: -5000, categoryId: 'cat1', date: '2027-02-10' })];
    const view = buildMonthBudgetView({
      period: MonthPeriod.parse('2027-03'),
      transactions: txs,
      allocations: [],
      categories,
      groups,
      carryOffset: new Map([['cat1', 10000]]),
    });
    // Chaîne calculée : -5000 ; + offset 10000 → 5000 (le carry-over continue là où YNAB4 s'arrête).
    expect(view.groups[0]!.categories[0]).toMatchObject({ balanceMins: 5000 });
  });
});
describe('BudgetService — en-tête YNAB4 (Income for…, avertissement)', () => {
  const categories: Category[] = [
    { id: 'catThis', groupId: 'grpIncome', name: 'Income:Available this month', position: 0, deletedAt: null },
    { id: 'catNext', groupId: 'grpIncome', name: 'Income:Available next month', position: 1, deletedAt: null },
    { id: 'cat1', groupId: 'grp1', name: 'Obligatoire:Eau', position: 0, deletedAt: null },
  ];
  const groups: CategoryGroup[] = [{ id: 'grpIncome', name: 'Income', position: 0, deletedAt: null }];

  it('incomeThis/NextMins : Σ par enveloppe Income du mois (transferts inclus, règle YNAB4)', () => {
    const transactions = [
      tx({ type: 'income', amountMins: 30000, categoryId: 'catThis', date: '2026-03-05' }),
      tx({ type: 'transfer', amountMins: 100000, categoryId: 'catThis', date: '2026-03-06' }), // YNAB4 compte les entrées catégorisées Income même en transfert
      tx({ type: 'income', amountMins: 377684, categoryId: 'catNext', date: '2026-02-20' }),
      tx({ type: 'income', amountMins: 99999, categoryId: 'catNext', date: '2026-04-01' }), // hors mois
      tx({ type: 'expense', amountMins: -5000, categoryId: 'catThis', date: '2026-03-05' }), // pas un revenu
      tx({ type: 'income', amountMins: 70000, categoryId: null, date: '2026-03-15' }), // revenu sans enveloppe
    ];
    const view = buildMonthBudgetView({ period, transactions, allocations: [], categories, groups });
    expect(view.incomeThisMins).toBe(130000);
    expect(view.incomeNextMins).toBe(0); // catNext de MARS : aucune ligne en mars
    expect(view.totals.incomeMins).toBe(100000); // brut = toutes les incomes du mois
  });

  it('uncategorizedCount : dépenses sans enveloppe sur comptes du budget uniquement', () => {
    const transactions = [
      tx({ type: 'expense', amountMins: -1000, categoryId: null, accountId: 'accOn', date: '2026-03-05' }),
      tx({ type: 'expense', amountMins: -2000, categoryId: null, accountId: 'accOff', date: '2026-03-05' }),
      tx({ type: 'expense', amountMins: -3000, categoryId: 'cat1', accountId: 'accOn', date: '2026-03-05' }),
      tx({ type: 'transfer', amountMins: 0, categoryId: null, accountId: 'accOn', date: '2026-03-05' }),
    ];
    const withClassification = buildMonthBudgetView({
      period, transactions, allocations: [], categories, groups,
      classification: { onBudgetAccountIds: new Set(['accOn']), closedAccountIds: null },
    });
    expect(withClassification.uncategorizedCount).toBe(1);
    const sansClassification = buildMonthBudgetView({ period, transactions, allocations: [], categories, groups });
    expect(sansClassification.uncategorizedCount).toBe(2); // accOn + accOff (tout compte « du budget »)
  });
});
