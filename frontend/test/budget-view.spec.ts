import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import BudgetView from '../src/views/BudgetView.vue';
import { formatMins } from '../src/utils/money.js';
import { currentMonthKey, shiftMonth, shortMonthLabel } from '../src/utils/dates.js';

const CURRENT = currentMonthKey();
const PREV = shiftMonth(CURRENT, -1);

vi.mock('../src/api/client.js', () => ({
  ApiError: class ApiError extends Error {
    constructor(public code: string, message: string) { super(message); this.name = 'ApiError'; }
  },
  api: {
    listAccounts: vi.fn(async () => ({ accounts: [] })),
    listGroups: vi.fn(async () => ({ groups: [] })),
    listCategories: vi.fn(async () => ({ categories: [] })),
    listTransactions: vi.fn(async () => ({ transactions: [] })),
    getReadyToAssign: vi.fn(async () => null),
    createTransaction: vi.fn(async () => ({ transaction: {} })),
    patchTransaction: vi.fn(async () => ({ transaction: {} })),
    deleteTransaction: vi.fn(async () => undefined),
    setAllocations: vi.fn(async () => null),
    getBudget: vi.fn(async (m: string) => monthData[m] ?? emptyBudget(m)),
  },
}));

import { api } from '../src/api/client.js';

const groups = [{ id: 'grp1', name: 'Vie courante', position: 0, deleted_at: null }];
const categories = [
  { id: 'cat1', group_id: 'grp1', name: 'Courses', position: 0, deleted_at: null },
  { id: 'cat2', group_id: 'grp1', name: 'Loisirs', position: 1, deleted_at: null },
];

type MonthFixture = {
  month: string;
  totals: { income_mins: number; allocated_mins: number; ready_to_assign_mins: number };
  groups: Array<{
    group_id: string;
    name: string;
    categories: Array<{
      category_id: string;
      name: string;
      allocated_mins: number;
      spent_mins: number;
      remaining_mins: number;
      balance_mins: number;
      deleted: boolean;
    }>;
  }>;
};

function emptyBudget(month: string): MonthFixture {
  return { month, totals: { income_mins: 0, allocated_mins: 0, ready_to_assign_mins: 0 }, groups: [] };
}

let monthData: Record<string, MonthFixture> = {};

function withAllocations(month: string, allocated: Record<string, number>, spent: Record<string, number> = {}, balance: Record<string, number> = {}): MonthFixture {
  return {
    month,
    totals: { income_mins: 0, allocated_mins: 0, ready_to_assign_mins: 0 },
    groups: [{
      group_id: 'grp1',
      name: 'Vie courante',
      categories: categories.map((c) => ({
        category_id: c.id,
        name: c.name,
        allocated_mins: allocated[c.id] ?? 0,
        spent_mins: spent[c.id] ?? 0,
        remaining_mins: (allocated[c.id] ?? 0) - (spent[c.id] ?? 0),
        balance_mins: balance[c.id] ?? 0,
        deleted: false,
      })),
    }],
  };
}

async function mountView() {
  const wrapper = mount(BudgetView);
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(api.setAllocations).mockClear();
  vi.mocked(api.getBudget).mockClear();
  monthData = {};
  vi.mocked(api.listGroups).mockResolvedValue({ groups });
  vi.mocked(api.listCategories).mockResolvedValue({ categories });
});

describe('BudgetView — grille YNAB glissante (13 mois)', () => {
  it('affiche 13 colonnes mois avec en-têtes français Budgetisé/Dépenses/Solde', async () => {
    const wrapper = await mountView();
    expect(wrapper.findAll('.month-label')).toHaveLength(13);
    const text = wrapper.text();
    expect(text).toContain('Budgetisé');
    expect(text).toContain('Dépenses');
    expect(text).toContain('Solde');
    // fenêtre glissante : du mois courant−12 au mois courant
    expect(text).toContain(shortMonthLabel(shiftMonth(CURRENT, -12)));
    expect(text).toContain(shortMonthLabel(CURRENT));
  });

  it('affiche les Dépenses en négatif et le Solde chaîné (balance_mins)', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, { cat1: 40000 }, { cat1: 15000 }, { cat1: 25000 });
    const wrapper = await mountView();
    const text = wrapper.text();
    expect(text).toContain(formatMins(-15000)); // Dépenses négatif
    expect(text).toContain(formatMins(25000)); // Solde chaîné
  });

  it('alerte visuellement quand le RTA d\'un mois est négatif (sans blocage)', async () => {
    const f = withAllocations(CURRENT, { cat1: 80000 });
    f.totals = { income_mins: 50000, allocated_mins: 80000, ready_to_assign_mins: -30000 };
    monthData[CURRENT] = f;
    const wrapper = await mountView();
    expect(wrapper.text()).toContain(formatMins(-30000));
    expect(wrapper.find('.rta.negative').exists()).toBe(true);
  });
});

describe('BudgetView — carry-over du mois précédent (FR-4)', () => {
  it('le bouton « Mois préc. » préremplit le mois courant ; Enregistrer persiste', async () => {
    monthData[PREV] = withAllocations(PREV, { cat1: 40000, cat2: 10000 });
    monthData[CURRENT] = withAllocations(CURRENT, {}); // lignes présentes dans la grille
    const wrapper = await mountView();

    await wrapper.find(`button[aria-label="Reprendre le budget de ${shortMonthLabel(CURRENT)}"]`).trigger('click');
    await flushPromises();

    // préremplissage local : input cat1 du mois courant = 400,00
    const input = wrapper.find(`input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`);
    expect((input.element as HTMLInputElement).value).toBe('400,00');

    // bouton Enregistrer apparu pour ce mois
    const save = wrapper.find(`button[aria-label="Enregistrer ${shortMonthLabel(CURRENT)}"]`);
    expect(save.exists()).toBe(true);
    await save.trigger('click');
    await flushPromises();

    expect(api.setAllocations).toHaveBeenCalledTimes(1);
    const [month, allocations] = vi.mocked(api.setAllocations).mock.calls[0]!;
    expect(month).toBe(CURRENT);
    expect(allocations).toEqual([
      { category_id: 'cat1', allocated_mins: 40000 },
      { category_id: 'cat2', allocated_mins: 10000 },
    ]);
  });

  it('mois précédent vide : message d\'info, aucun préremplissage', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {}); // lignes présentes, tout à 0
    const wrapper = await mountView();
    await wrapper.find(`button[aria-label="Reprendre le budget de ${shortMonthLabel(CURRENT)}"]`).trigger('click');
    await flushPromises();
    expect(wrapper.find('.alert.info').text()).toContain('Aucune allocation le mois précédent');
    const input = wrapper.find(`input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`);
    expect((input.element as HTMLInputElement).value).toBe('0,00');
  });
});

describe('BudgetView — navigation glissante et mois ciblé (FR-6)', () => {
  it('« › » décale la fenêtre d\'un mois', async () => {
    const wrapper = await mountView();
    expect(vi.mocked(api.getBudget).mock.calls.map((c) => c[0])).toContain(CURRENT);
    await wrapper.find('button[aria-label="Mois suivant"]').trigger('click');
    await flushPromises();
    const called = vi.mocked(api.getBudget).mock.calls.map((c) => c[0]);
    expect(called).toContain(shiftMonth(CURRENT, 1));
    expect(called).toContain(shiftMonth(CURRENT, -11));
  });

  it('cliquer un en-tête de mois le cible (mise en évidence YNAB)', async () => {
    const wrapper = await mountView();
    const other = shiftMonth(CURRENT, -12);
    await wrapper.findAll('.month-label').at(0)!.trigger('click');
    await flushPromises();
    const focused = wrapper.findAll('th.focused-month');
    expect(focused).toHaveLength(1);
    expect(focused[0]!.text()).toContain(shortMonthLabel(other));
  });
});

describe('BudgetView — déplacements entre enveloppes (mois ciblé)', () => {
  it('déplacement : total du mois préservé, puis Enregistrer → PUT du mois ciblé', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, { cat1: 40000, cat2: 10000 });
    const wrapper = await mountView();

    await wrapper.find('#tr-source').setValue('cat1');
    await wrapper.find('#tr-target').setValue('cat2');
    await wrapper.find('#tr-amount').setValue('150');
    await wrapper.findAll('button').find((b) => b.text() === 'Transférer')!.trigger('click');
    await flushPromises();

    const input1 = wrapper.find(`input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`);
    const input2 = wrapper.find(`input[aria-label="Allocation de Loisirs (${shortMonthLabel(CURRENT)})"]`);
    expect((input1.element as HTMLInputElement).value).toBe(formatMins(25000).replace(' €', ''));
    expect((input2.element as HTMLInputElement).value).toBe(formatMins(25000).replace(' €', ''));

    await wrapper.find(`button[aria-label="Enregistrer ${shortMonthLabel(CURRENT)}"]`).trigger('click');
    await flushPromises();

    expect(api.setAllocations).toHaveBeenCalledTimes(1);
    const [month, allocations] = vi.mocked(api.setAllocations).mock.calls[0]!;
    expect(month).toBe(CURRENT);
    expect(allocations.reduce((sum: number, a: { allocated_mins: number }) => sum + a.allocated_mins, 0)).toBe(50000);
  });

  it('refuse un déplacement sans source/cible valides', async () => {
    const wrapper = await mountView();
    await wrapper.find('#tr-source').setValue('cat1');
    await flushPromises();
    const targetOptions = wrapper.find('#tr-target').findAll('option').map((o) => o.attributes('value'));
    expect(targetOptions).not.toContain('cat1');

    await wrapper.find('#tr-amount').setValue('10');
    await wrapper.findAll('button').find((b) => b.text() === 'Transférer')!.trigger('click');
    await flushPromises();
    expect(wrapper.find('.alert.error').text()).toContain('source et une enveloppe cible');
    expect(api.setAllocations).not.toHaveBeenCalled();
  });
});