/**
 * Store Pinia — état global (comptes, groupes, enveloppes, mois sélectionné).
 */
import { computed, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { api } from '../api/client.js';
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
} from '../api/types.js';
import { currentMonthKey } from '../utils/dates.js';

export const useBudgetStore = defineStore('budget', () => {
  const accounts = ref<Account[]>([]);
  const allAccounts = ref<Account[]>([]); // inclut les comptes clôturés (sidebar YNAB4)
  const groups = ref<CategoryGroup[]>([]);
  const categories = ref<Category[]>([]);
  const transactions = ref<Transaction[]>([]);
  const month = ref<string>(currentMonthKey());
  const budget = ref<MonthBudget | null>(null);
  const readyToAssign = ref<ReadyToAssign | null>(null);
  const error = ref<string | null>(null);
  const info = ref<string | null>(null);
  const bankReport = ref<BankImportReport | null>(null);
  const netWorth = ref<NetWorthReport | null>(null);

  // Densité partagée registre + budget (budget-density) : clé unique pb.density,
  // migration silencieuse depuis l'ancienne clé pb.register.density au premier
  // chargement (le store est créé une seule fois par session d'app).
  const DENSITY_KEY = 'pb.density';
  const LEGACY_DENSITY_KEY = 'pb.register.density';
  function loadDensity(): boolean {
    try {
      const v = localStorage.getItem(DENSITY_KEY);
      if (v !== null) return v === '1';
      const legacy = localStorage.getItem(LEGACY_DENSITY_KEY);
      if (legacy !== null) {
        const val = legacy === '1';
        localStorage.setItem(DENSITY_KEY, val ? '1' : '0');
        localStorage.removeItem(LEGACY_DENSITY_KEY);
        return val;
      }
      return false;
    } catch {
      return false;
    }
  }
  const denseMode = ref(loadDensity());
  watch(denseMode, (v) => {
    try {
      localStorage.setItem(DENSITY_KEY, v ? '1' : '0');
    } catch {
      /* stockage indisponible */
    }
  });

  const openAccounts = computed(() => accounts.value.filter((a) => a.closed_at === null));
  const activeCategories = computed(() => categories.value.filter((c) => c.deleted_at === null));

  function setError(e: unknown): void {
    error.value = e instanceof Error ? e.message : String(e);
  }

  function clearMessages(): void {
    error.value = null;
    info.value = null;
  }

  async function loadAccounts(): Promise<void> {
    accounts.value = (await api.listAccounts()).accounts;
  }

  async function loadAllAccounts(): Promise<void> {
    allAccounts.value = (await api.listAccounts(true)).accounts;
  }

  async function loadStructure(): Promise<void> {
    const [g, c] = await Promise.all([api.listGroups(), api.listCategories()]);
    groups.value = g.groups;
    categories.value = c.categories;
  }

  async function loadTransactions(filter: TransactionFilter = {}): Promise<void> {
    transactions.value = (await api.listTransactions(filter)).transactions;
  }

  async function loadBudget(m: string = month.value): Promise<void> {
    budget.value = await api.getBudget(m);
  }

  async function loadReadyToAssign(m: string = month.value): Promise<void> {
    readyToAssign.value = await api.getReadyToAssign(m);
  }

  async function loadMonthData(m: string = month.value): Promise<void> {
    await Promise.all([loadBudget(m), loadReadyToAssign(m)]);
  }

  /** Série mensuelle « Valeur nette » (rapport YNAB4, SPEC.md §5). */
  async function loadNetWorth(filter: { from?: string; to?: string; accounts?: readonly string[] } = {}): Promise<void> {
    netWorth.value = await api.getNetWorth(filter);
  }

  async function init(): Promise<void> {
    clearMessages();
    await Promise.all([loadAccounts(), loadAllAccounts(), loadStructure(), loadTransactions({})]);
    await loadMonthData();
  }

  function setMonth(m: string): void {
    month.value = m;
  }

  // --- actions métier (passerelles API + rafraîchissement) ---

  async function addTransaction(input: {
    account_id: string;
    category_id?: string | null;
    transfer_account_id?: string | null;
    date: string;
    amount_mins: number;
    type: 'expense' | 'income' | 'transfer';
    note?: string | null;
    payee?: string | null;
    /** Éclat YNAB4 : sous-lignes Σ == montant global (SPEC.md v2.0 §6.1). */
    splits?: { category_id: string | null; transfer_account_id: string | null; payee: string | null; amount_mins: number }[];
  }): Promise<void> {
    clearMessages();
    await api.createTransaction(input);
    info.value = 'Transaction enregistrée';
    await Promise.all([loadTransactions({}), loadMonthData()]);
  }

  async function updateTransaction(id: string, patch: Record<string, unknown>): Promise<void> {
    clearMessages();
    await api.patchTransaction(id, patch);
    info.value = 'Transaction mise à jour';
    await Promise.all([loadTransactions({}), loadMonthData()]);
  }

  async function removeTransaction(id: string): Promise<void> {
    clearMessages();
    await api.deleteTransaction(id);
    info.value = 'Transaction supprimée';
    await Promise.all([loadTransactions({}), loadMonthData()]);
  }

  async function mergeTransactions(keepId: string, mergeId: string): Promise<void> {
    clearMessages();
    await api.mergeTransactions(keepId, mergeId);
    info.value = 'Transactions fusionnées';
    await Promise.all([loadTransactions({}), loadMonthData()]);
  }

  /**
   * Réconciliation d'un compte (SPEC.md v3.0) : retourne l'ajustement créé (null si
   * solde conforme) + l'écart ; le message post-réconciliation est composé par la vue.
   */
  async function reconcileAccount(id: string, input: { date: string; balance_mins: number }): Promise<{ adjustment: Transaction | null; difference_mins: number }> {
    clearMessages();
    const result = await api.reconcileAccount(id, input);
    await Promise.all([loadTransactions({}), loadMonthData()]);
    return result;
  }

  async function importBankFile(accountId: string, text: string): Promise<BankImportReport> {
    clearMessages();
    const report = await api.importBankLcl(accountId, text);
    bankReport.value = report;
    info.value = `Import relevé : ${report.matched.length} appariée(s), ${report.created.length} créée(s), ${report.ambiguous.length} ambiguë(s)`;
    await Promise.all([loadTransactions({}), loadMonthData()]);
    return report;
  }

  async function createAccount(name: string, openingBalanceMins?: number, bankId?: string | null): Promise<void> {
    clearMessages();
    await api.createAccount({ name, opening_balance_mins: openingBalanceMins, bank_id: bankId });
    info.value = `Compte « ${name} » ajouté`; // CR-4 FR-15 : retour positif après création
    await Promise.all([loadAccounts(), loadAllAccounts()]);
  }

  async function updateAccount(id: string, patch: { name?: string; opening_balance_mins?: number; bank_id?: string | null }): Promise<void> {
    clearMessages();
    await api.updateAccount(id, patch);
    await loadAccounts();
  }

  async function closeAccount(id: string): Promise<void> {
    clearMessages();
    await api.closeAccount(id);
    await Promise.all([loadAccounts(), loadAllAccounts()]);
  }

  async function createGroup(name: string): Promise<void> {
    clearMessages();
    await api.createGroup(name);
    info.value = `Groupe « ${name} » ajouté`; // CR-4 FR-15
    await loadStructure();
  }

  async function renameGroup(id: string, name: string): Promise<void> {
    clearMessages();
    await api.renameGroup(id, name);
    await loadStructure();
  }

  async function deleteGroup(id: string): Promise<void> {
    clearMessages();
    await api.deleteGroup(id);
    await loadStructure();
  }

  async function createCategory(groupId: string, name: string): Promise<void> {
    clearMessages();
    await api.createCategory({ group_id: groupId, name });
    const g = groups.value.find((x) => x.id === groupId); // CR-4 FR-15
    info.value = `Enveloppe « ${name} » ajoutée${g ? ` à ${g.name}` : ''}`;
    await loadStructure();
  }

  async function renameCategory(id: string, name: string): Promise<void> {
    clearMessages();
    await api.renameCategory(id, name);
    await loadStructure();
  }

  async function deleteCategory(id: string): Promise<void> {
    clearMessages();
    await api.deleteCategory(id);
    await loadStructure();
  }

  async function saveAllocations(m: string, allocations: Array<{ category_id: string; allocated_mins: number }>): Promise<void> {
    clearMessages();
    await api.setAllocations(m, allocations);
    info.value = 'Allocations enregistrées';
    await loadMonthData(m);
  }

  return {
    accounts, allAccounts, groups, categories, transactions, month, budget, readyToAssign, error, info, bankReport, netWorth, denseMode,
    openAccounts, activeCategories,
    init, setMonth, loadMonthData, loadTransactions, loadNetWorth,
    addTransaction, updateTransaction, removeTransaction, mergeTransactions, reconcileAccount, importBankFile,
    createAccount, updateAccount, closeAccount,
    createGroup, renameGroup, deleteGroup,
    createCategory, renameCategory, deleteCategory,
    saveAllocations,
  };
});