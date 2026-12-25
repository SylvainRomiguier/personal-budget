/**
 * Éclat YNAB4 (« Split (multiple categories)… ») — SPEC.md v2.0 §6.2 :
 * dropdown enveloppe → mode éclat, Σ sous-lignes == montant global (R1 bloquant),
 * registre : ligne parente dépliable avec sous-lignes en lecture.
 */
import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import DraftRow from '../src/components/DraftRow.vue';
import RegisterView from '../src/views/RegisterView.vue';
import { SPLIT_OPTION_ID } from '../src/utils/splits.js';
import { currentMonthKey } from '../src/utils/dates.js';
import type { Draft } from '../src/components/DraftRow.vue';
import type { Transaction } from '../src/api/types.js';

const routeParams = vi.hoisted(() => ({ id: 'acc1' }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ params: routeParams }),
}));

vi.mock('../src/api/client.js', () => ({
  ApiError: class ApiError extends Error {
    constructor(public code: string, message: string) { super(message); this.name = 'ApiError'; }
  },
  api: {
    listAccounts: vi.fn(async () => ({ accounts: [] })),
    listGroups: vi.fn(async () => ({ groups: [] })),
    listCategories: vi.fn(async () => ({ categories: [] })),
    listTransactions: vi.fn(async () => ({ transactions: [] })),
    getBudget: vi.fn(async () => null),
    getReadyToAssign: vi.fn(async () => null),
    createTransaction: vi.fn(async () => ({ transaction: {} })),
    patchTransaction: vi.fn(async () => ({ transaction: {} })),
    deleteTransaction: vi.fn(async () => undefined),
    importBankLcl: vi.fn(async () => ({ account_id: 'acc1', bank_id: null, bank_id_mismatch: false, period: { from: '', to: '' }, opening_balance_mins: 0, closing_balance_mins: 0, file_transactions: 0, matched: [], created: [], ambiguous: [] })),
    mergeTransactions: vi.fn(async () => ({ transaction: {} })),
  },
}));

import { api } from '../src/api/client.js';
import { useBudgetStore } from '../src/stores/budget.js';

const thisMonth = currentMonthKey();

const baseDraft = (): Draft => ({
  type: 'expense',
  date: `${thisMonth}-15`,
  amountText: '893,68',
  categoryId: SPLIT_OPTION_ID,
  transferAccountId: '',
  payee: '',
  note: '',
  splits: [],
});

const draftRowProps = {
  accountId: 'acc1',
  onBudget: true,
  showCategory: true,
  showNote: true,
  hasBankRows: false,
  payeeOptions: [],
  envelopeOptions: [{ id: 'cat1', label: 'Courses' }],
  accountOptions: [],
};

beforeEach(() => {
  setActivePinia(createPinia());
  routeParams.id = 'acc1';
  vi.mocked(api.listAccounts).mockResolvedValue({
    accounts: [
      { id: 'acc1', name: 'Courant', opening_balance_mins: 0, position: 0, on_budget: true, closed_at: null },
      { id: 'acc2', name: 'Épargne', opening_balance_mins: 0, position: 1, on_budget: true, closed_at: null },
    ],
  });
  vi.mocked(api.listGroups).mockResolvedValue({ groups: [] });
  vi.mocked(api.listCategories).mockResolvedValue({ categories: [] });
  vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [] });
});

describe('DraftRow — mode éclat', () => {
  it('affiche le pied SplitEditor (Σ + ajout de sous-ligne) quand l’enveloppe est « __split__ »', () => {
    const wrapper = mount(DraftRow, { props: { ...draftRowProps, draft: baseDraft() } });
    expect(wrapper.text()).toContain('Σ sous-lignes');
    expect(wrapper.find('button').text()).toBeTruthy();
    expect(wrapper.text()).toContain('+ Ajouter une sous-ligne');
  });

  it('R1 bloquant : Σ sous-lignes ≠ montant global → erreur store, pas de création', async () => {
    const wrapper = mount(DraftRow, { props: { ...draftRowProps, draft: reactive(baseDraft()) } });
    const store = useBudgetStore();
    // Deux sous-lignes : 500,00 + 300,00 ≠ 893,68.
    const add = wrapper.findAll('button').find((b) => b.text() === '+ Ajouter une sous-ligne');
    await add!.trigger('click');
    await add!.trigger('click');
    const amounts = wrapper.findAll('input[aria-label="Montant de la sous-ligne (€)"]');
    expect(amounts).toHaveLength(2);
    await amounts[0]!.setValue('500,00');
    await amounts[1]!.setValue('300,00');
    await wrapper.findAll('button').find((b) => b.text() === 'Enregistrer')!.trigger('click');
    await flushPromises();
    expect(store.error).toMatch(/somme des sous-lignes/i);
    expect(api.createTransaction).not.toHaveBeenCalled();
  });

  it('Σ correct : crée la transaction avec splits, parent sans enveloppe', async () => {
    const wrapper = mount(DraftRow, { props: { ...draftRowProps, draft: reactive(baseDraft()) } });
    const store = useBudgetStore();
    const add = wrapper.findAll('button').find((b) => b.text() === '+ Ajouter une sous-ligne');
    await add!.trigger('click');
    await add!.trigger('click');
    const amounts = wrapper.findAll('input[aria-label="Montant de la sous-ligne (€)"]');
    await amounts[0]!.setValue('500,00');
    await amounts[1]!.setValue('393,68');
    // R3 : dépense d'un compte du budget → chaque sous-ligne exige une enveloppe.
    await wrapper.findAll('button').find((b) => b.text() === 'Enregistrer')!.trigger('click');
    await flushPromises();
    expect(store.error).toMatch(/exige une enveloppe/i);
    expect(api.createTransaction).not.toHaveBeenCalled();
    // R3 satisfait : on renseigne les enveloppes des deux sous-lignes (FuzzyCombobox :
    // focus → saisie → Entrée valide la correspondance avec l'option existante).
    const enveloppeInputs = wrapper.findAll('input[aria-label="Enveloppe"]');
    expect(enveloppeInputs).toHaveLength(3); // parente + 2 sous-lignes
    for (const input of enveloppeInputs.slice(1)) {
      const el = input.element as HTMLInputElement;
      el.dispatchEvent(new FocusEvent('focus'));
      await flushPromises();
      el.value = 'Courses';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await flushPromises();
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await flushPromises();
    }
    await wrapper.findAll('button').find((b) => b.text() === 'Enregistrer')!.trigger('click');
    await flushPromises();
    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(api.createTransaction).mock.calls[0]![0];
    expect(payload.category_id).toBeNull();
    expect(payload.splits).toHaveLength(2);
    expect(payload.splits?.every((s: { amount_mins: number }) => s.amount_mins > 0)).toBe(true);
  });
});

describe('RegisterView — avertissement « à classer » unifié (bank = manual)', () => {
  const manualUncategorized: Transaction = {
    id: 't8', account_id: 'acc1', category_id: null, transfer_account_id: null,
    date: `${thisMonth}-08`, amount_mins: -1200, type: 'expense', note: null, payee: 'Marché',
    cleared: false, source: 'manual', created_at: '', updated_at: '',
  };

  it('affiche le badge d’avertissement sur une dépense manuelle sans enveloppe (compte du budget)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [manualUncategorized] });
    const wrapper = mount(RegisterView, { global: { plugins: [] } });
    await flushPromises();
    expect(wrapper.text()).toContain('à classer');
  });
});

describe('RegisterView — ligne parente d’éclat dépliable', () => {
  const splitTransaction: Transaction = {
    id: 't9', account_id: 'acc1', category_id: null, transfer_account_id: null,
    date: `${thisMonth}-15`, amount_mins: -89368, type: 'expense', note: null, payee: 'virt compte joint',
    cleared: true, created_at: '', updated_at: '',
    splits: [
      { id: 's1', transaction_id: 't9', position: 0, category_id: 'cat1', transfer_account_id: null, payee: 'Carrefour', amount_mins: -50000 },
      { id: 's2', transaction_id: 't9', position: 1, category_id: 'cat2', transfer_account_id: null, payee: 'Énergie', amount_mins: -39368 },
    ],
  };

  it('affiche « Split (multiple categories)… » et déplie/replie les sous-lignes', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [splitTransaction] });
    const wrapper = mount(RegisterView, { global: { plugins: [] } });
    await flushPromises();
    expect(wrapper.text()).toContain('Split (multiple categories)…');
    const toggle = wrapper.find('[aria-label="Déplier les sous-lignes"]');
    expect(toggle.exists()).toBe(true);
    // Replié par défaut : pas de sous-lignes affichées.
    expect(wrapper.text()).not.toContain('Carrefour');
    await toggle.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Carrefour');
    expect(wrapper.text()).toContain('Énergie');
    await wrapper.find('[aria-label="Replier les sous-lignes"]').trigger('click');
    await flushPromises();
    expect(wrapper.text()).not.toContain('Carrefour');
  });

  it('avertit sur les sous-lignes sans enveloppe (compte du budget) : badge + message', async () => {
    const splitWithGap: Transaction = {
      ...splitTransaction,
      id: 't10',
      splits: [
        { id: 's1', transaction_id: 't10', position: 0, category_id: 'cat1', transfer_account_id: null, payee: 'Carrefour', amount_mins: -50000 },
        { id: 's2', transaction_id: 't10', position: 1, category_id: null, transfer_account_id: null, payee: 'Énergie', amount_mins: -39368 },
      ],
    };
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [splitWithGap] });
    const wrapper = mount(RegisterView, { global: { plugins: [] } });
    await flushPromises();
    await wrapper.find('[aria-label="Déplier les sous-lignes"]').trigger('click');
    await flushPromises();
    // Badge d'avertissement sur la sous-ligne sans enveloppe + message global.
    expect(wrapper.text()).toContain('à classer');
    expect(wrapper.text()).toContain('sans enveloppe');
  });
});