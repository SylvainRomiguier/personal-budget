/**
 * Service domaine pur : série mensuelle « Valeur nette » du rapport YNAB4 (SPEC.md §5).
 *
 * H1 : solde de fin de mois d'un compte = solde initial + Σ contributions signées
 *      (contributionToBalance, FR-06) des transactions non supprimées datées ≤ fin du mois.
 *      La période [from..to] ne borne QUE les mois affichés : le solde est reporté
 *      depuis le début de l'historique (bug fix : les transactions antérieures à `from`
 *      étaient auparavant ignorées).
 * H2 (validée contre YNAB4) : assets = Σ des soldes de fin de mois POSITIFS de TOUS les
 *      comptes sélectionnés ; debts = Σ des |soldes| NÉGATIFS (affichés en positif) ;
 *      net = assets − debts. Le on/off-budget ne joue aucun rôle dans ce rapport.
 * H3 : les comptes clôturés restent comptés (historique YNAB4) — filtrage par compte
 *      éventuel laissé au cas d'usage.
 */
import type { Account, Transaction } from '../entities.js';
import type { Mins } from '../value-objects/mins.js';
import { contributionToBalance } from '../value-objects/mins.js';
import { MonthPeriod } from '../value-objects/month-period.js';

export interface NetWorthPoint {
  month: string; // YYYY-MM
  assetsMins: Mins;
  debtsMins: Mins;
  netWorthMins: Mins;
}

export interface NetWorthView {
  months: NetWorthPoint[];
  /** Agrégats de la légende YNAB4 = dernier mois de la série (0 si série vide). */
  totals: { assetsMins: Mins; debtsMins: Mins; netWorthMins: Mins };
}

/** Index absolu d'un mois YYYY-MM (year*12 + month−1), pour chaîner les mois civils. */
function monthIndex(key: string): number {
  return Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1;
}

function shiftMonthKey(key: string, delta: number): string {
  const total = monthIndex(key) + delta;
  const year = Math.floor(total / 12);
  const mo = (total % 12) + 1;
  return `${year}-${String(mo).padStart(2, '0')}`;
}

/** Solde de fin de mois d'un compte (H1) : initial + Σ contributions signées jusqu'à la fin du mois. */
export function endOfMonthBalanceMins(
  account: Account,
  transactions: readonly Transaction[],
  monthKey: string,
): Mins {
  const end = MonthPeriod.parse(monthKey).lastDay();
  return transactions
    .filter((t) => t.deletedAt === null && t.date <= end)
    .reduce((sum, t) => sum + contributionToBalance(t, account.id), account.openingBalanceMins);
}

/**
 * Série mensuelle [from..to] bornes incluses (H2). Pur : aucune IO.
 * Throws InvalidMonthError via MonthPeriod.parse si un mois est invalide.
 */
export function netWorthSeries(
  accounts: readonly Account[],
  transactions: readonly Transaction[],
  from: string,
  to: string,
): NetWorthPoint[] {
  const fromIdx = monthIndex(MonthPeriod.parse(from).key);
  const toIdx = monthIndex(MonthPeriod.parse(to).key);
  const live = transactions.filter((t) => t.deletedAt === null);

  // Contributions cumulées par compte et par mois civil (H1).
  const perAccount = new Map<string, Map<number, Mins>>();
  for (const t of live) {
    const idx = monthIndex(t.date.slice(0, 7));
    for (const accId of [t.accountId, t.transferAccountId]) {
      if (accId === null) continue;
      const contribution = contributionToBalance(t, accId);
      if (contribution === 0) continue;
      const byIdx = perAccount.get(accId) ?? new Map<number, Mins>();
      byIdx.set(idx, (byIdx.get(idx) ?? 0) + contribution);
      perAccount.set(accId, byIdx);
    }
  }

  const assetsByIdx = new Map<number, Mins>();
  const debtsByIdx = new Map<number, Mins>();
  for (const acc of accounts) {
    const byIdx = perAccount.get(acc.id);
    // H1 : solde reporté depuis le début de l'historique — toute contribution antérieure
    // à `from` est incluse (la période ne borne que l'affichage, pas le calcul).
    let balance = acc.openingBalanceMins;
    if (byIdx !== undefined) {
      for (const [idx, contribution] of byIdx) {
        if (idx < fromIdx) balance += contribution;
      }
    }
    for (let idx = fromIdx; idx <= toIdx; idx++) {
      balance += byIdx?.get(idx) ?? 0;
      // H2 : répartition par signe, tous comptes confondus (sémantique YNAB4).
      if (balance > 0) assetsByIdx.set(idx, (assetsByIdx.get(idx) ?? 0) + balance);
      else debtsByIdx.set(idx, (debtsByIdx.get(idx) ?? 0) + (balance < 0 ? -balance : 0));
    }
  }

  const months: NetWorthPoint[] = [];
  for (let idx = fromIdx; idx <= toIdx; idx++) {
    const assets = assetsByIdx.get(idx) ?? 0;
    const debts = debtsByIdx.get(idx) ?? 0;
    months.push({
      month: shiftMonthKey(from, idx - fromIdx),
      assetsMins: assets,
      debtsMins: debts,
      netWorthMins: assets - debts,
    });
  }
  return months;
}

/** Agrégats de légende = dernier point de la série (0/0/0 si vide). */
export function netWorthTotals(months: readonly NetWorthPoint[]): NetWorthView['totals'] {
  const last = months[months.length - 1];
  return last
    ? { assetsMins: last.assetsMins, debtsMins: last.debtsMins, netWorthMins: last.netWorthMins }
    : { assetsMins: 0, debtsMins: 0, netWorthMins: 0 };
}