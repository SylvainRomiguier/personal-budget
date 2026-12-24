/**
 * net-worth-service (SPEC ReportView, H1–H3) : série mensuelle Valeur nette.
 * Pur — aucune IO.
 */
import { describe, it, expect } from 'vitest';
import { netWorthSeries, endOfMonthBalanceMins } from '../../src/domain/services/net-worth-service.js';
import type { Account, Transaction } from '../../src/domain/entities.js';

function account(id: string, opening: number, onBudget = true): Account {
  return {
    id, name: id, openingBalanceMins: opening, position: 0,
    onBudget, bankId: null, closedAt: null,
  };
}

function tx(accountId: string, date: string, amountMins: number, type: 'expense' | 'income' | 'transfer' = 'expense', transferAccountId: string | null = null): Transaction {
  return {
    id: `${accountId}-${date}-${amountMins}-${type}`, accountId, transferAccountId,
    categoryId: null, date, amountMins, type, note: null, payee: null,
    source: 'manual', deletedAt: null, createdAt: '', updatedAt: '',
  } as Transaction;
}

describe('endOfMonthBalanceMins (H1)', () => {
  it('solde = initial + Σ contributions signées jusqu’à la fin du mois (transferts inclus)', () => {
    const acc = account('a', 1000);
    const txs = [
      tx('a', '2025-01-05', -200),                    // dépense : -200
      tx('a', '2025-01-20', 500, 'income'),           // revenu : +500
      tx('a', '2025-02-10', 300, 'transfer', 'b'),    // sortie : -300
      tx('a', '2025-03-10', -9999),                   // hors du mois testé
    ];
    expect(endOfMonthBalanceMins(acc, txs, '2025-01')).toBe(1000 - 200 + 500);
    expect(endOfMonthBalanceMins(acc, txs, '2025-02')).toBe(1000 - 200 + 500 - 300);
  });

  it('exclut les transactions soft-supprimées', () => {
    const acc = account('a', 100);
    const deleted = { ...tx('a', '2025-01-05', -50), deletedAt: '2025-02-01' } as Transaction;
    expect(endOfMonthBalanceMins(acc, [deleted], '2025-01')).toBe(100);
  });
});

describe('netWorthSeries (H2)', () => {
  const accounts = [account('on1', 10000), account('off1', 0, false), account('off2', 0, false)];
  const txs = [
    tx('on1', '2025-01-05', 2000),            // solde +12000 → assets
    tx('off1', '2025-01-06', -3000),          // solde -3000 → debts 3000
    tx('off2', '2025-01-07', 500, 'income'),  // solde +500 → assets
  ];

  it('H2 (YNAB4) : assets = Σ soldes positifs ; debts = Σ |soldes négatifs| ; tous comptes confondus', () => {
    const series = netWorthSeries(accounts, txs, '2025-01', '2025-01');
    expect(series).toEqual([
      { month: '2025-01', assetsMins: 12500, debtsMins: 3000, netWorthMins: 9500 },
    ]);
  });

  it('la période ne borne que l\'affichage : le solde est reporté depuis le début de l\'historique', () => {
    // Transactions antérieures à `from` doivent être incluses dans le solde de départ.
    const txsPre = [
      tx('on1', '2024-06-01', 5000),           // antérieure à from
      tx('off1', '2024-06-01', -4000),         // dette antérieure à from
      tx('on1', '2025-01-05', 2000),
    ];
    const series = netWorthSeries(accounts, txsPre, '2025-01', '2025-01');
    // on1 : 10000 + 5000 + 2000 = 17000 (assets) ; off1 : -4000 ( debts 4000)
    expect(series).toEqual([
      { month: '2025-01', assetsMins: 17000, debtsMins: 4000, netWorthMins: 13000 },
    ]);
  });

  it('chaîne mois par mois (carry des contributions selon la date)', () => {
    const txs2 = [
      tx('on1', '2025-01-05', 1000),
      tx('on1', '2025-02-05', 1000),
      tx('off1', '2025-02-15', -800),
    ];
    const series = netWorthSeries(accounts, txs2, '2025-01', '2025-03');
    expect(series.map((p) => [p.month, p.assetsMins, p.debtsMins, p.netWorthMins])).toEqual([
      ['2025-01', 11000, 0, 11000],
      ['2025-02', 12000, 800, 11200],
      ['2025-03', 12000, 800, 11200],
    ]);
  });

  it('un solde qui redevient positif change de camp (assets ↔ debts)', () => {
    const txs3 = [
      tx('off1', '2025-01-05', -3000),   // janvier : dette 3000
      tx('off1', '2025-02-05', 3000),    // février : retour à 0 → ni assets ni debts
    ];
    const series = netWorthSeries([account('off1', 0, false)], txs3, '2025-01', '2025-02');
    expect(series.map((p) => [p.month, p.assetsMins, p.debtsMins, p.netWorthMins])).toEqual([
      ['2025-01', 0, 3000, -3000],
      ['2025-02', 0, 0, 0],
    ]);
  });

  it('mois sans activité = 0/0/0 ; enchaîne les années (déc → jan)', () => {
    const series = netWorthSeries([account('on1', 0)], [tx('on1', '2024-12-15', 100)], '2024-12', '2025-02');
    expect(series.map((p) => p.month)).toEqual(['2024-12', '2025-01', '2025-02']);
    expect(series[0]!.assetsMins).toBe(100);
    expect(series[1]!.assetsMins).toBe(100);
  });
});