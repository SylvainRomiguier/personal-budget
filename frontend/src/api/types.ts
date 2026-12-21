/** Types miroir de l'API (JSON snake_case, montants en centimes entiers). */

export type TransactionType = 'expense' | 'income' | 'transfer';

export interface Account {
  id: string;
  name: string;
  opening_balance_mins: number;
  position: number;
  /** YNAB4 : compte dans le budget ou hors budget. */
  on_budget: boolean;
  closed_at: string | null;
}

export interface CategoryGroup {
  id: string;
  name: string;
  position: number;
  deleted_at: string | null;
}

export interface Category {
  id: string;
  group_id: string;
  name: string;
  position: number;
  deleted_at: string | null;
}

export interface Transaction {
  id: string;
  account_id: string;
  category_id: string | null;
  transfer_account_id: string | null;
  date: string;
  amount_mins: number;
  type: TransactionType;
  note: string | null;
  payee: string | null;
  /** YNAB4 : transaction réglée ou non (pied de page du registre). */
  cleared: boolean;
  created_at: string;
  updated_at: string;
}

export interface TransactionFilter {
  account_id?: string;
  category_id?: string;
  from?: string;
  to?: string;
  type?: TransactionType;
  q?: string;
}

export interface BudgetCategoryView {
  category_id: string;
  name: string;
  allocated_mins: number;
  spent_mins: number;
  remaining_mins: number;
  /** Solde carry-over chaîné (FR-3). */
  balance_mins: number;
  deleted: boolean;
}

export interface BudgetGroupView {
  group_id: string;
  name: string;
  categories: BudgetCategoryView[];
}

export interface MonthBudget {
  month: string;
  totals: {
    income_mins: number;
    allocated_mins: number;
    ready_to_assign_mins: number;
  };
  /** Dépenses sans enveloppe sur comptes du budget (avertissement). */
  uncategorized_count: number;
  /** Revenus « YNAB4 » : enveloppes Income:Available this/next month. */
  income_this_mins: number;
  income_next_mins: number;
  groups: BudgetGroupView[];
}

export interface ReadyToAssign {
  month: string;
  income_mins: number;
  allocated_mins: number;
  ready_to_assign_mins: number;
}