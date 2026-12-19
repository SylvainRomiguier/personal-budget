import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import TransactionsView from '../src/views/TransactionsView.vue';
import type { Transaction } from '../src/api/types.js';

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
const categories = [{ id: 'cat1', group_id: 'grp1', name: 'Courses', position: 0, deleted_at: null }];
const transactions: Transaction[] = [
  { id: 't1', account_id: 'acc1', category_id: 'cat1', transfer_account_id: null, date: '2026-03-15', amount_mins: -2500, type: 'expense', note: 'restaurant', payee: 'Carrefour', cleared: true, created_at: '', updated_at: '' },
  { id: 't2', account_id: 'acc1', category_id: null, transfer_account_id: 'acc2', date: '2026-03-01', amount_mins: 5000, type: 'transfer', note: null, payee: null, cleared: true, created_at: '', updated_at: '' },
];

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(api.listAccounts).mockResolvedValue({ accounts });
  vi.mocked(api.listCategories).mockResolvedValue({ categories });
  vi.mocked(api.listTransactions).mockResolvedValue({ transactions });
  vi.mocked(api.deleteTransaction).mockResolvedValue(undefined);
});

describe('TransactionsView — liste et filtres (UC-11)', () => {
  it('affiche les transactions avec montants formatés', async () => {
    const wrapper = mount(TransactionsView);
    await flushPromises();
    const text = wrapper.text();
    expect(text).toContain('restaurant');
    expect(text).toContain('-25,00 €');
    expect(wrapper.findAll('tbody tr')).toHaveLength(2);
  });

  it('Filtrer transmet les critères à l API', async () => {
    vi.mocked(api.listTransactions).mockClear();
    const wrapper = mount(TransactionsView);
    await flushPromises();
    vi.mocked(api.listTransactions).mockClear();

    await wrapper.find('#f-account').setValue('acc1');
    await wrapper.find('#f-type').setValue('expense');
    await wrapper.find('#f-q').setValue('restaurant');
    await wrapper.find('#f-from').setValue('2026-03-01');
    await wrapper.find('#f-to').setValue('2026-03-31');
    await wrapper.findAll('button').find((b) => b.text() === 'Filtrer')!.trigger('submit');
    await flushPromises();

    expect(api.listTransactions).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.listTransactions).mock.calls[0]![0]).toEqual({
      account_id: 'acc1',
      category_id: undefined,
      from: '2026-03-01',
      to: '2026-03-31',
      type: 'expense',
      q: 'restaurant',
    });
  });

  it('Réinitialiser vide les filtres et recharge', async () => {
    vi.mocked(api.listTransactions).mockClear();
    const wrapper = mount(TransactionsView);
    await flushPromises();
    vi.mocked(api.listTransactions).mockClear();

    await wrapper.find('#f-q').setValue('x');
    await wrapper.findAll('button').find((b) => b.text() === 'Réinitialiser')!.trigger('click');
    await flushPromises();

    expect(api.listTransactions).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.listTransactions).mock.calls[0]![0]).toEqual({});
    expect((wrapper.find('#f-q').element as HTMLInputElement).value).toBe('');
  });

  it('Supprimer appelle DELETE puis recharge', async () => {
    vi.mocked(api.deleteTransaction).mockResolvedValue(undefined);
    vi.mocked(api.listTransactions).mockClear();
    const wrapper = mount(TransactionsView);
    await flushPromises();

    await wrapper.find('tbody tr button[aria-label^="Supprimer la transaction"]').trigger('click');
    await flushPromises();
    expect(api.deleteTransaction).toHaveBeenCalledTimes(1);
  });

  it('colonne Bénéficiaire rendue ; actions en boutons icônes (CR-2 FR-10/12)', async () => {
    const wrapper = mount(TransactionsView);
    await flushPromises();
    expect(wrapper.text()).toContain('Bénéficiaire');
    expect(wrapper.text()).toContain('Carrefour');
    expect(wrapper.find('button[aria-label^="Modifier la transaction"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label^="Supprimer la transaction"]').exists()).toBe(true);
  });

  it('boîte de dialogue d\'édition : PATCH avec le Bénéficiaire modifié (CR-2 FR-11)', async () => {
    vi.mocked(api.patchTransaction).mockResolvedValue({ transaction: {} } as never);
    const wrapper = mount(TransactionsView);
    await flushPromises();
    await wrapper.find('button[aria-label^="Modifier la transaction"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('.modal-backdrop').exists()).toBe(true);
    await wrapper.find('#ed-payee').setValue('Boucherie');
    await wrapper.find('.modal-backdrop form').trigger('submit');
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.patchTransaction).mock.calls[0]![1]).toMatchObject({ payee: 'Boucherie' });
    // SEC-1 : le corps du PATCH ne touche pas transfer_account_id (sinon 422 sur une ligne transfer)
    expect(vi.mocked(api.patchTransaction).mock.calls[0]![1]).not.toHaveProperty('transfer_account_id');
  });
});