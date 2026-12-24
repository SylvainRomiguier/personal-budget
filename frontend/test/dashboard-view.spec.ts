import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import DashboardView from '../src/views/DashboardView.vue';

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
  { id: 'acc2', name: 'Épargne', opening_balance_mins: -2500, position: 1, on_budget: true, closed_at: null },
];

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(api.listAccounts).mockResolvedValue({ accounts });
  vi.mocked(api.listCategories).mockResolvedValue({ categories: [] });
  vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [] });
  vi.mocked(api.getReadyToAssign).mockResolvedValue({
    month: '2026-12',
    ready_to_assign_mins: 1000,
    income_mins: 5000,
    allocated_mins: 4000,
  });
});

describe('DashboardView — cartes KPI « Pastel Planner » (CR-3 FR-14)', () => {
  it('affiche les quatre cartes KPI avec leurs valeurs formatées', async () => {
    const wrapper = mount(DashboardView);
    await flushPromises();

    expect(wrapper.findAll('.kpi-row .kpi')).toHaveLength(4);
    const text = wrapper.text();
    expect(text).toContain('À budgéter');
    expect(text).not.toContain('Ready to Assign');
    expect(text).toContain('Revenus du mois');
    expect(text).toContain('Alloué');
    expect(text).toContain('Solde total');
    expect(text).toContain('10,00 €'); // RTA
    expect(text).toContain('50,00 €'); // revenus
    expect(text).toContain('40,00 €'); // alloué
    expect(text).toContain('75,00 €'); // solde total = 100,00 + (-25,00)
  });

  it('met en garde sans bloquer quand le RTA est négatif', async () => {
    vi.mocked(api.getReadyToAssign).mockResolvedValue({
      month: '2026-12',
      ready_to_assign_mins: -500,
      income_mins: 1000,
      allocated_mins: 1500,
    });
    const wrapper = mount(DashboardView);
    await flushPromises();

    expect(wrapper.text()).toContain('« À budgéter » est négatif');
    expect(wrapper.text()).not.toContain('Ready to Assign');
    expect(wrapper.find('.alert.warn').exists()).toBe(true);
  });
});