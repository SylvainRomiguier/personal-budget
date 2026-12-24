/**
 * Cas d'usage — rapports (SPEC ReportView). Mince : validation des bornes de mois
 * → service domaine pur → vue. Les défauts (1er mois d'activité → mois courant)
 * vivent ici, pas dans le domaine.
 */
import { MonthPeriod } from '../../domain/value-objects/month-period.js';
import { netWorthSeries, netWorthTotals, type NetWorthView } from '../../domain/services/net-worth-service.js';
import type { AccountRepository, TransactionRepository } from '../ports/out.js';
import type { ReportUseCases } from '../ports/in.js';

/** Mois civil courant (YYYY-MM, fuseau local). */
function systemCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export class ReportUseCasesImpl implements ReportUseCases {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly transactions: TransactionRepository,
    /** Mois courant (injectable pour les tests) ; défaut : horloge système. */
    private readonly nowMonth: () => string = systemCurrentMonth,
  ) {}

  netWorth(from?: string, to?: string, accountIds?: readonly string[]): NetWorthView {
    if (from !== undefined) MonthPeriod.parse(from); // lève InvalidMonthError (→ 400) si invalide
    if (to !== undefined) MonthPeriod.parse(to);
    const all = this.accounts.list({ includeClosed: true });
    const accounts = accountIds && accountIds.length > 0 ? all.filter((a) => accountIds.includes(a.id)) : all;
    const txs = this.transactions.list({});
    const firstActivity = txs.length > 0 ? txs.map((t) => t.date.slice(0, 7)).sort()[0]! : this.nowMonth();
    const months = netWorthSeries(accounts, txs, from ?? firstActivity, to ?? this.nowMonth());
    return { months, totals: netWorthTotals(months) };
  }
}