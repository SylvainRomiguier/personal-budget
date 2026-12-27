/** Types miroir de l'API (JSON snake_case, montants en centimes entiers). */

export type TransactionType = 'expense' | 'income' | 'transfer';
/** Origine d'une transaction : saisie manuelle, import d'un relevé bancaire, ou ajustement de réconciliation (SPEC.md v3.0). */
export type TransactionSource = 'manual' | 'bank' | 'reconciliation';

export interface Account {
  id: string;
  name: string;
  opening_balance_mins: number;
  position: number;
  /** YNAB4 : compte dans le budget ou hors budget. */
  on_budget: boolean;
  closed_at: string | null;
  /** Identifiant bancaire (IBAN/RIB) saisi par l'utilisateur ; souple, valide un import de relevé. */
  bank_id?: string | null;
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

/** Sous-ligne d'un éclat (« Split (multiple categories)… », SPEC.md v2.0 §6.1). */
export interface SplitLine {
  id: string;
  transaction_id: string;
  position: number;
  category_id: string | null;
  transfer_account_id: string | null;
  payee: string | null;
  /** Signé selon FR-02 (même convention que la transaction parente). */
  amount_mins: number;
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
  /** SPEC.md v3.0 : « cadenas » persisté posé par la réconciliation (indicatif uniquement). */
  reconciled?: boolean;
  /** Origine : 'manual' (saisie) ou 'bank' (import relevé bancaire). Absent = 'manual'. */
  source?: TransactionSource;
  /** Sous-lignes d'un éclat ; absent si la transaction n'est pas éclatée. */
  splits?: SplitLine[];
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

// --- Import relevé bancaire LCL (SPEC §8) ---

/** Ligne du relevé appariée à une transaction existante (mise à jour + réglée). */
export interface BankImportMatchedEntry {
  transaction_id: string;
  date: string;
  amount_mins: number;
  enriched: string[];
}

/** Ligne du relevé ayant créé une nouvelle transaction (non classée, non réglée). */
export interface BankImportCreatedEntry {
  transaction_id: string;
  date: string;
  amount_mins: number;
  payee: string | null;
}

/** Ligne du relevé laissée sans appariement certain (ex-æquo). */
export interface BankImportAmbiguousEntry {
  date: string;
  amount_mins: number;
  candidates: number;
}

export interface BankImportReport {
  account_id: string;
  bank_id: string | null;
  bank_id_mismatch: boolean;
  period: { from: string; to: string };
  opening_balance_mins: number;
  closing_balance_mins: number;
  file_transactions: number;
  matched: BankImportMatchedEntry[];
  created: BankImportCreatedEntry[];
  ambiguous: BankImportAmbiguousEntry[];
}

/** Rapport « Valeur nette » façon YNAB4 — série mensuelle (SPEC.md §5). */
export interface NetWorthPoint {
  month: string; // YYYY-MM
  assets_mins: number;
  debts_mins: number;
  net_worth_mins: number;
}

export interface NetWorthReport {
  months: NetWorthPoint[];
  /** Agrégats de la légende (dernier mois de la série). */
  totals: { assets_mins: number; debts_mins: number; net_worth_mins: number };
}