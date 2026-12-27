/**
 * Tests réconciliation d'un compte (SPEC.md v3.0) — modale façon YNAB : validation de
 * saisie, « Utilisez ce montant », appel API + message post-réconciliation, avertissement
 * enveloppe (ajustement dépense sans enveloppe sur compte du budget), cadenas indicatif.
 */
import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import RegisterView from '../src/views/RegisterView.vue';
import { currentDateKey } from '../src/utils/dates.js';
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
    reconcileAccount: vi.fn(async () => ({ adjustment: null, difference_mins: 0 })),
  },
}));

import { api } from '../src/api/client.js';

const accounts = [{ id: 'acc1', name: 'Courant', opening_balance_mins: 0, position: 0, on_budget: true, closed_at: null }];
const groups = [{ id: 'grp1', name: 'Vie courante', position: 0, deleted_at: null }];
const categories = [{ id: 'cat1', group_id: 'grp1', name: 'Courses', position: 0, deleted_at: null }];

function tx(over: Partial<Transaction> = {}): Transaction {
  return {
    id: 't1', account_id: 'acc1', category_id: 'cat1', transfer_account_id: null,
    date: '2026-12-15', amount_mins: -2500, type: 'expense', note: null, payee: 'X',
    cleared: true, reconciled: false, created_at: '', updated_at: '', ...over,
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  routeParams.id = 'acc1';
  vi.mocked(api.listAccounts).mockResolvedValue({ accounts });
  vi.mocked(api.listGroups).mockResolvedValue({ groups });
  vi.mocked(api.listCategories).mockResolvedValue({ categories });
  vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [tx()] });
  vi.mocked(api.reconcileAccount).mockResolvedValue({ adjustment: null, difference_mins: 0 });
});

/** Ouvre la modale de réconciliation depuis le pied du registre. */
async function openModal(wrapper: ReturnType<typeof mount>): Promise<void> {
  const button = wrapper.findAll('button').find((b) => b.text().includes('Réconcilier le compte'));
  await button!.trigger('click');
  await flushPromises();
}

describe('RegisterView — réconciliation (SPEC.md v3.0)', () => {
  it('modale : saisie vide désactive la confirmation, « Utilisez ce montant » remplit puis active', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await openModal(wrapper);

    const confirm = () => wrapper.findAll('button').find((b) => b.text().includes('Commencer la réconciliation'))!;
    expect(confirm().attributes('disabled')).toBeDefined();

    // Solde réglé = 0 + (-2500) = -2500 → « -25,00 ».
    const link = wrapper.findAll('button').find((b) => b.text().includes('Utilisez ce montant'))!;
    await link.trigger('click');
    await flushPromises();
    const amount = wrapper.find('input[inputmode="decimal"]');
    expect((amount.element as HTMLInputElement).value).toBe('-25,00');
    expect(confirm().attributes('disabled')).toBeUndefined();

    await confirm().trigger('click');
    await flushPromises();
    expect(api.reconcileAccount).toHaveBeenCalledWith('acc1', { date: currentDateKey(), balance_mins: -2500 });
    expect(wrapper.text()).toContain('aucun ajustement, solde déjà conforme');
  });

  it('saisie invalide : la confirmation reste désactivée', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await openModal(wrapper);
    const amount = wrapper.find('input[inputmode="decimal"]');
    (amount.element as HTMLInputElement).value = 'abc';
    await amount.trigger('input');
    await flushPromises();
    const confirm = wrapper.findAll('button').find((b) => b.text().includes('Commencer la réconciliation'))!;
    expect(confirm.attributes('disabled')).toBeDefined();
  });

  it('cadenas indicatif : affiché uniquement sur les transactions reconciled', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [tx({ id: 't1', reconciled: true }), tx({ id: 't2', cleared: false, reconciled: false })] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.findAll('.reconciled-lock')).toHaveLength(1);
  });

  it('ajustement dépense sans enveloppe sur compte du budget : avertissement d\'affectation', async () => {
    vi.mocked(api.reconcileAccount).mockResolvedValue({ adjustment: tx({ type: 'expense', category_id: null, amount_mins: -4000 }), difference_mins: -4000 });
    const wrapper = mount(RegisterView);
    await flushPromises();
    await openModal(wrapper);
    const amount = wrapper.find('input[inputmode="decimal"]');
    (amount.element as HTMLInputElement).value = '-25,00';
    await amount.trigger('input');
    await flushPromises();
    const confirm = wrapper.findAll('button').find((b) => b.text().includes('Commencer la réconciliation'))!;
    await confirm.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Affectez l\'ajustement à une enveloppe');
  });

  it('revenu d\'ajustement sans enveloppe : pas d\'avertissement enveloppe (FR-11)', async () => {
    vi.mocked(api.reconcileAccount).mockResolvedValue({ adjustment: tx({ type: 'income', category_id: null, amount_mins: 2500 }), difference_mins: 2500 });
    const wrapper = mount(RegisterView);
    await flushPromises();
    await openModal(wrapper);
    const amount = wrapper.find('input[inputmode="decimal"]');
    (amount.element as HTMLInputElement).value = '25,00';
    await amount.trigger('input');
    await flushPromises();
    const confirm = wrapper.findAll('button').find((b) => b.text().includes('Commencer la réconciliation'))!;
    await confirm.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('ajustement créé');
    expect(wrapper.text()).not.toContain('Affectez l\'ajustement');
  });
});