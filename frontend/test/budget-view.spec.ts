import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import BudgetView from '../src/views/BudgetView.vue';
import { formatMins } from '../src/utils/money.js';
import { currentMonthKey } from '../src/utils/dates.js';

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
    setAllocations: vi.fn(async () => null),
  },
}));

import { api } from '../src/api/client.js';

const groups = [{ id: 'grp1', name: 'Vie courante', position: 0, deleted_at: null }];
const categories = [
  { id: 'cat1', group_id: 'grp1', name: 'Courses', position: 0, deleted_at: null },
  { id: 'cat2', group_id: 'grp1', name: 'Loisirs', position: 1, deleted_at: null },
];

function budgetFixture(month: string) {
  return {
    month,
    totals: { income_mins: 60000, allocated_mins: 50000, ready_to_assign_mins: 10000 },
    groups: [{
      group_id: 'grp1',
      name: 'Vie courante',
      categories: [
        { category_id: 'cat1', name: 'Courses', allocated_mins: 40000, spent_mins: 15000, remaining_mins: 25000, deleted: false },
        { category_id: 'cat2', name: 'Loisirs', allocated_mins: 10000, spent_mins: 0, remaining_mins: 10000, deleted: false },
      ],
    }],
  };
}

function mockData(rtaMins = 10000) {
  vi.mocked(api.listGroups).mockResolvedValue({ groups });
  vi.mocked(api.listCategories).mockResolvedValue({ categories });
  vi.mocked(api.getBudget).mockResolvedValue(budgetFixture(currentMonthKey()) as never);
  vi.mocked(api.getReadyToAssign).mockResolvedValue({
    month: currentMonthKey(), income_mins: 60000, allocated_mins: 50000, ready_to_assign_mins: rtaMins,
  } as never);
  vi.mocked(api.setAllocations).mockResolvedValue(null as never);
}

async function mountView() {
  const wrapper = mount(BudgetView);
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(api.setAllocations).mockClear();
  mockData();
});

describe('BudgetView — vue mensuelle (FR-17) et déplacements (FR-16)', () => {
  it('affiche alloué/dépensé/restant par enveloppe', async () => {
    const wrapper = await mountView();
    const text = wrapper.text();
    expect(text).toContain(formatMins(25000)); // restant cat1
    expect(text).toContain(formatMins(15000)); // dépensé cat1
    expect(text).toContain(formatMins(10000)); // restant cat2
  });

  it('alerte visuellement quand le Ready to Assign est négatif (FR-18, sans blocage)', async () => {
    mockData(-30000);
    const wrapper = await mountView();
    expect(wrapper.text()).toContain(formatMins(-30000));
    expect(wrapper.find('.alert.warn').exists()).toBe(true);
  });

  it('déplacement entre enveloppes : total préservé, puis Enregistrer → PUT complet', async () => {
    const wrapper = await mountView();

    // Formulaire de déplacement : cat1 → cat2, 150,00 €
    await wrapper.find('#tr-source').setValue('cat1');
    await wrapper.find('#tr-target').setValue('cat2');
    await wrapper.find('#tr-amount').setValue('150');
    await wrapper.findAll('button').find((b) => b.text() === 'Transférer')!.trigger('click');
    await flushPromises();

    // Les inputs d'allocation locaux reflètent le déplacement (400→250, 100→250)
    const inputs = wrapper.findAll('input.num');
    expect((inputs[0]!.element as HTMLInputElement).value).toBe(formatMins(25000).replace(' €', ''));
    expect((inputs[1]!.element as HTMLInputElement).value).toBe(formatMins(25000).replace(' €', ''));

    // Enregistrer → setAllocations avec le total du mois (50000 préservé)
    await wrapper.findAll('button').find((b) => b.text().includes('Enregistrer'))!.trigger('click');
    await flushPromises();

    expect(api.setAllocations).toHaveBeenCalledTimes(1);
    const [month, allocations] = vi.mocked(api.setAllocations).mock.calls[0]!;
    expect(month).toBe(currentMonthKey());
    expect(allocations.reduce((sum: number, a: { allocated_mins: number }) => sum + a.allocated_mins, 0)).toBe(50000);
  });

  it('refuse un déplacement sans source/cible valides', async () => {
    const wrapper = await mountView();
    // l'UI exclut la source des cibles : impossible de choisir cat1→cat1
    await wrapper.find('#tr-source').setValue('cat1');
    await flushPromises();
    const targetOptions = wrapper.find('#tr-target').findAll('option').map((o) => o.attributes('value'));
    expect(targetOptions).not.toContain('cat1');

    // cible manquante → erreur
    await wrapper.find('#tr-amount').setValue('10');
    await wrapper.findAll('button').find((b) => b.text() === 'Transférer')!.trigger('click');
    await flushPromises();
    expect(wrapper.find('.alert.error').text()).toContain('source et une enveloppe cible');
    expect(api.setAllocations).not.toHaveBeenCalled();
  });
});