/**
 * Client API — fetch JSON vers le backend local (/api).
 * Les erreurs métier ({error:{code,message}}) deviennent des ApiError.
 */
import type {
  Account,
  BankImportReport,
  Category,
  CategoryGroup,
  MonthBudget,
  NetWorthReport,
  ReadyToAssign,
  Transaction,
  TransactionFilter,
} from './types.js';

export class ApiError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // B2 : ne déclarer Content-Type: application/json QUE s'il y a un corps.
  // Sans ce garde, Fastify rejette les DELETE/GET sans corps avec
  // « Body cannot be empty when content-type is set to 'application/json' ».
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined) headers.set('Content-Type', 'application/json');
  const res = await fetch(path, {
    ...init,
    headers,
  });
  if (res.status === 204) return undefined as T;
  let data: unknown = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } }).error;
    throw new ApiError(err?.code ?? 'unknown', err?.message ?? `HTTP ${res.status}`);
  }
  return data as T;
}

function query(params: Record<string, string | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') qs.set(key, value);
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export const api = {
  // Comptes
  listAccounts: (includeClosed = false) =>
    request<{ accounts: Account[] }>(`/api/accounts${query({ include_closed: includeClosed ? 'true' : undefined })}`),
  createAccount: (input: { name: string; opening_balance_mins?: number; bank_id?: string | null }) =>
    request<{ account: Account }>('/api/accounts', { method: 'POST', body: JSON.stringify(input) }),
  updateAccount: (id: string, patch: { name?: string; opening_balance_mins?: number; bank_id?: string | null }) =>
    request<{ account: Account }>(`/api/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  closeAccount: (id: string) => request<void>(`/api/accounts/${id}`, { method: 'DELETE' }),

  // Groupes
  listGroups: (includeDeleted = false) =>
    request<{ groups: CategoryGroup[] }>(`/api/groups${query({ include_deleted: includeDeleted ? 'true' : undefined })}`),
  createGroup: (name: string) => request<{ group: CategoryGroup }>('/api/groups', { method: 'POST', body: JSON.stringify({ name }) }),
  renameGroup: (id: string, name: string) =>
    request<{ group: CategoryGroup }>(`/api/groups/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteGroup: (id: string) => request<void>(`/api/groups/${id}`, { method: 'DELETE' }),

  // Enveloppes
  listCategories: (filter: { group_id?: string; include_deleted?: boolean } = {}) =>
    request<{ categories: Category[] }>(`/api/categories${query({ group_id: filter.group_id, include_deleted: filter.include_deleted ? 'true' : undefined })}`),
  createCategory: (input: { group_id: string; name: string }) =>
    request<{ category: Category }>('/api/categories', { method: 'POST', body: JSON.stringify(input) }),
  renameCategory: (id: string, name: string) =>
    request<{ category: Category }>(`/api/categories/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteCategory: (id: string) => request<void>(`/api/categories/${id}`, { method: 'DELETE' }),

  // Transactions
  listTransactions: (filter: TransactionFilter = {}) =>
    request<{ transactions: Transaction[] }>(`/api/transactions${query(filter as Record<string, string | undefined>)}`),
  createTransaction: (input: {
    account_id: string;
    category_id?: string | null;
    transfer_account_id?: string | null;
    date: string;
    amount_mins: number;
    type: 'expense' | 'income' | 'transfer';
    note?: string | null;
    payee?: string | null;
    /** Éclat (« Split (multiple categories)… ») : montants en grandeurs positives. */
    splits?: Array<{ category_id?: string | null; transfer_account_id?: string | null; payee?: string | null; amount_mins: number }>;
  }) => request<{ transaction: Transaction }>('/api/transactions', { method: 'POST', body: JSON.stringify(input) }),
  patchTransaction: (id: string, patch: Record<string, unknown>) =>
    request<{ transaction: Transaction }>(`/api/transactions/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteTransaction: (id: string) => request<void>(`/api/transactions/${id}`, { method: 'DELETE' }),
  mergeTransactions: (keepId: string, mergeId: string) =>
    request<{ transaction: Transaction }>('/api/transactions/merge', { method: 'POST', body: JSON.stringify({ keep_id: keepId, merge_id: mergeId }) }),

  // Réconciliation d'un compte (SPEC.md v3.0) : { date, balance_mins } → { adjustment, difference_mins }
  reconcileAccount: (id: string, input: { date: string; balance_mins: number }) =>
    request<{ adjustment: Transaction | null; difference_mins: number }>(`/api/accounts/${id}/reconcile`, { method: 'POST', body: JSON.stringify(input) }),

  // Import relevé bancaire LCL (SPEC §8)
  importBankLcl: (accountId: string, text: string) =>
    request<BankImportReport>('/api/import/bank-lcl', { method: 'POST', body: JSON.stringify({ account_id: accountId, text }) }),

  // Budget
  getBudget: (month: string) => request<MonthBudget>(`/api/budget/${month}`),
  setAllocations: (month: string, allocations: Array<{ category_id: string; allocated_mins: number }>) =>
    request<MonthBudget>(`/api/budget/${month}/allocations`, { method: 'PUT', body: JSON.stringify({ allocations }) }),
  getReadyToAssign: (month: string) => request<ReadyToAssign>(`/api/ready-to-assign/${month}`),

  // Rapport « Valeur nette » (SPEC ReportView §5)
  getNetWorth: (filter: { from?: string; to?: string; accounts?: readonly string[] } = {}) =>
    request<NetWorthReport>(
      `/api/reports/net-worth${query({
        from: filter.from,
        to: filter.to,
        accounts: filter.accounts && filter.accounts.length > 0 ? filter.accounts.join(',') : undefined,
      })}`,
    ),
};