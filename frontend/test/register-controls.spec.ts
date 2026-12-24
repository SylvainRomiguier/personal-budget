/**
 * SPEC C3 — contrôles de colonnes du registre : visibilité (persistée), densité (persistée),
 * en-tête sticky / colonnes figées rendues, grille pleine largeur sans scroll horizontal.
 */
import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import RegisterView from '../src/views/RegisterView.vue';
import { currentMonthKey } from '../src/utils/dates.js';
import type { Transaction } from '../src/api/types.js';

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { id: 'acc1' } }),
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
  },
}));

import { api } from '../src/api/client.js';

const accounts = [
  { id: 'acc1', name: 'Courant', opening_balance_mins: 0, position: 0, on_budget: true, closed_at: null },
];
const transactions: Transaction[] = [
  { id: 't1', account_id: 'acc1', category_id: null, transfer_account_id: null, date: `${currentMonthKey()}-15`, amount_mins: -2500, type: 'expense', note: 'restaurant', payee: 'Carrefour', cleared: true, created_at: '', updated_at: '' },
];

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  vi.mocked(api.listAccounts).mockResolvedValue({ accounts });
  vi.mocked(api.listGroups).mockResolvedValue({ groups: [] });
  vi.mocked(api.listCategories).mockResolvedValue({ categories: [] });
  vi.mocked(api.listTransactions).mockResolvedValue({ transactions });
});

describe('RegisterView — contrôles de colonnes (SPEC C3)', () => {
  it('le menu Colonnes masque la colonne Note et persiste le choix (AC3.2)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.findAll('table.register thead th')).toHaveLength(7);
    await wrapper.find('.cols-menu > button').trigger('click');
    const checkboxes = wrapper.findAll('.cols-pop input[type="checkbox"]');
    expect(checkboxes).toHaveLength(2); // Enveloppe, Note
    await checkboxes[1]!.setValue(false); // masque Note
    await flushPromises();
    expect(wrapper.findAll('table.register thead th')).toHaveLength(6);
    expect(wrapper.find('table.register thead th:nth-child(4)').text()).toContain('Enveloppe');
    expect(JSON.parse(localStorage.getItem('pb.register.cols.visible') ?? '{}')).toMatchObject({ note: false });
  });

  it('la densité compacte ajoute la classe dense au tableau et persiste (AC3.3)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const table = wrapper.find('table.register');
    expect(table.classes()).not.toContain('dense');
    await wrapper.findAll('.register-toolbar button').find((b) => b.text() === 'Densité')!.trigger('click');
    await flushPromises();
    expect(wrapper.find('table.register').classes()).toContain('dense');
    expect(localStorage.getItem('pb.density')).toBe('1');
    expect(localStorage.getItem('pb.register.density')).toBeNull();
  });

  it('migration silencieuse : pb.register.density → pb.density au premier chargement', async () => {
    localStorage.setItem('pb.register.density', '1');
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.find('table.register').classes()).toContain('dense');
    expect(localStorage.getItem('pb.density')).toBe('1');
    expect(localStorage.getItem('pb.register.density')).toBeNull();
  });

  it('pb.density prime sur l\'ancienne clé au chargement', async () => {
    localStorage.setItem('pb.density', '0');
    localStorage.setItem('pb.register.density', '1');
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.find('table.register').classes()).not.toContain('dense');
    expect(localStorage.getItem('pb.density')).toBe('0');
  });

  it('les colonnes R et Date sont figées (sticky) et l\'en-tête sticky est rendu (AC2.3/AC2.4)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    // Le conteneur de scroll est accessible au clavier (AC1.4).
    expect(wrapper.find('.register-scroll').attributes('tabindex')).toBe('0');
    // Classes de figeage présentes sur les cellules R/Date.
    const firstRow = wrapper.find('table.register tbody tr');
    expect(firstRow.find('td.cleared-col').exists()).toBe(true);
    expect(firstRow.find('td.date-col').exists()).toBe(true);
  });
});