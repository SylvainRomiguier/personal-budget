import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import TransactionEntryView from '../src/views/TransactionEntryView.vue';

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
  },
}));

import { api } from '../src/api/client.js';

const accounts = [
  { id: 'acc1', name: 'Courant', opening_balance_mins: 10000, position: 0, on_budget: true, closed_at: null },
  { id: 'acc2', name: 'Épargne', opening_balance_mins: 0, position: 1, on_budget: true, closed_at: null },
];
const groups = [{ id: 'grp1', name: 'Vie courante', position: 0, deleted_at: null }];
const categories = [
  { id: 'cat1', group_id: 'grp1', name: 'Courses', position: 0, deleted_at: null },
  { id: 'cat2', group_id: 'grp1', name: 'Loisirs', position: 1, deleted_at: null },
];

function mockStructure() {
  vi.mocked(api.listAccounts).mockResolvedValue({ accounts });
  vi.mocked(api.listGroups).mockResolvedValue({ groups });
  vi.mocked(api.listCategories).mockResolvedValue({ categories });
  vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [] });
  vi.mocked(api.getBudget).mockResolvedValue(null as never);
  vi.mocked(api.getReadyToAssign).mockResolvedValue(null as never);
}

async function mountView() {
  const wrapper = mount(TransactionEntryView, { global: { plugins: [] } });
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(api.createTransaction).mockClear();
  mockStructure();
});

describe('TransactionEntryView — règles du formulaire (FR-10/11/12)', () => {
  it('dépense : enveloppe requise (message d erreur, aucun appel API)', async () => {
    const wrapper = await mountView();
    // compte + montant, mais pas d enveloppe
    await wrapper.find('#tx-account').setValue('acc1');
    await wrapper.find('#tx-amount').setValue('12,34');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(wrapper.find('.alert.error').text()).toContain('Une dépense doit être affectée à une enveloppe');
    expect(api.createTransaction).not.toHaveBeenCalled();
  });

  it('dépense complète : montant saisi en grandeur positive, enveloppe fournie', async () => {
    vi.mocked(api.createTransaction).mockResolvedValue({ transaction: {} } as never);
    const wrapper = await mountView();
    await wrapper.find('#tx-account').setValue('acc1');
    await wrapper.find('#tx-amount').setValue('12,34');
    await wrapper.find('#tx-category').setValue('cat1');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(api.createTransaction).mock.calls[0]![0];
    expect(payload).toMatchObject({
      account_id: 'acc1',
      category_id: 'cat1',
      amount_mins: 1234, // grandeur positive (A3) ; le backend signe
      type: 'expense',
    });
  });

  it('Bénéficiaire (payee) transmis à l\'API quand rempli (CR-2 FR-10)', async () => {
    vi.mocked(api.createTransaction).mockResolvedValue({ transaction: {} } as never);
    const wrapper = await mountView();
    await wrapper.find('#tx-account').setValue('acc1');
    await wrapper.find('#tx-amount').setValue('12,34');
    await wrapper.find('#tx-category').setValue('cat1');
    await wrapper.find('#tx-payee').setValue('Carrefour');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createTransaction).mock.calls[0]![0]).toMatchObject({ payee: 'Carrefour' });
  });

  it('revenu : pas de select enveloppe, category_id null', async () => {
    const wrapper = await mountView();
    await wrapper.find('input[value="income"]').setValue(true);
    await flushPromises();
    expect(wrapper.find('#tx-category').exists()).toBe(false);

    await wrapper.find('#tx-account').setValue('acc1');
    await wrapper.find('#tx-amount').setValue('2000');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createTransaction).mock.calls[0]![0]).toMatchObject({ type: 'income', category_id: null, amount_mins: 200000 });
  });

  it('transfert : compte destination requis ; le select exclut le compte source', async () => {
    const wrapper = await mountView();
    await wrapper.find('#tx-account').setValue('acc1');
    await wrapper.find('input[value="transfer"]').setValue(true);
    await flushPromises();
    expect(wrapper.find('#tx-target').exists()).toBe(true);

    // l'UI exclut déjà le compte source des destinations (impossible de choisir le même)
    const targetOptions = wrapper.find('#tx-target').findAll('option').map((o) => o.attributes('value'));
    expect(targetOptions).not.toContain('acc1');
    expect(targetOptions).toContain('acc2');

    // destination manquante → erreur
    await wrapper.find('#tx-amount').setValue('10');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('.alert.error').text()).toContain('compte destination');
    expect(api.createTransaction).not.toHaveBeenCalled();

    // destination valide → OK
    await wrapper.find('#tx-target').setValue('acc2');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createTransaction).mock.calls[0]![0]).toMatchObject({
      account_id: 'acc1', transfer_account_id: 'acc2', type: 'transfer', category_id: null,
    });
  });

  it('montant invalide → erreur', async () => {
    const wrapper = await mountView();
    await wrapper.find('#tx-account').setValue('acc1');
    await wrapper.find('#tx-amount').setValue('abc');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('.alert.error').text()).toContain('montant valide');
    expect(api.createTransaction).not.toHaveBeenCalled();
  });
});