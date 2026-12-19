import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import ReportView from '../src/views/ReportView.vue';
import { currentMonthKey, shiftMonth, lastDayOfMonth } from '../src/utils/dates.js';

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

const categories = [
  { id: 'cat1', group_id: 'grp1', name: 'Courses', position: 0, deleted_at: null },
  { id: 'cat2', group_id: 'grp1', name: 'Loisirs', position: 1, deleted_at: null },
];

function tx(date: string, categoryId: string | null, amountMins: number) {
  return {
    id: `${date}-${categoryId ?? 'none'}`, account_id: 'acc1', category_id: categoryId,
    transfer_account_id: null, date, amount_mins: amountMins, type: 'expense' as const,
    note: null, payee: null, cleared: true, created_at: '', updated_at: '',
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(api.listCategories).mockResolvedValue({ categories });
  vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [] });
});

describe('ReportView — dépenses par enveloppe sur une période (v1)', () => {
  it('agrège les dépenses du mois courant par enveloppe + total', async () => {
    const month = currentMonthKey();
    vi.mocked(api.listTransactions).mockResolvedValue({
      transactions: [
        tx(`${month}-05`, 'cat1', -1000),
        tx(`${month}-10`, 'cat1', -500),
        tx(`${month}-12`, 'cat2', -250),
      ],
    });

    const wrapper = mount(ReportView);
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Calculer')!.trigger('submit');
    await flushPromises();

    const text = wrapper.text();
    expect(text).toContain('Courses');
    expect(text).toContain('Loisirs');
    expect(text).toContain('15,00 €'); // cat1 : 1000+500
    expect(text).toContain('2,50 €');  // cat2
    // ligne de total
    expect(wrapper.text()).toContain('17,50 €');
    // CR-3 FR-14 : colonne « % du total » avec barre de progression
    expect(wrapper.text()).toContain('% du total');
    expect(wrapper.text()).toContain('86 %'); // 15,00 / 17,50
    expect(wrapper.text()).toContain('14 %'); // 2,50 / 17,50
    expect(wrapper.findAll('.bar')).toHaveLength(2);
  });

  it('exclut les dépenses hors période (filtre client)', async () => {
    const month = currentMonthKey();
    const previous = shiftMonth(month, -1);
    vi.mocked(api.listTransactions).mockResolvedValue({
      transactions: [
        tx(`${month}-05`, 'cat1', -1000),
        tx(`${previous}-28`, 'cat1', -99999), // mois précédent : hors période par défaut
      ],
    });

    const wrapper = mount(ReportView);
    await flushPromises();
    await wrapper.findAll('button').find((b) => b.text() === 'Calculer')!.trigger('submit');
    await flushPromises();

    expect(wrapper.text()).toContain('10,00 €');
    expect(wrapper.text()).not.toContain('999,99');
  });

  it('passe from/to/type=expense à l API au calcul', async () => {
    vi.mocked(api.listTransactions).mockClear();
    const wrapper = mount(ReportView);
    await flushPromises();
    vi.mocked(api.listTransactions).mockClear();

    await wrapper.findAll('button').find((b) => b.text() === 'Calculer')!.trigger('submit');
    await flushPromises();

    expect(api.listTransactions).toHaveBeenCalledTimes(1);
    const filter = vi.mocked(api.listTransactions).mock.calls[0]![0]!;
    expect(filter).toMatchObject({ type: 'expense' });
    expect(filter.from).toMatch(/^\d{4}-\d{2}-01$/);
    expect(filter.to).toBe(lastDayOfMonth(currentMonthKey()));
  });
});