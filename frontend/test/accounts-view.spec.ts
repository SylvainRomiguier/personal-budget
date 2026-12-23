import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import AccountsView from '../src/views/AccountsView.vue';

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
    createAccount: vi.fn(async () => ({ account: {} })),
    createGroup: vi.fn(async () => ({ group: {} })),
    createCategory: vi.fn(async () => ({ category: {} })),
    updateAccount: vi.fn(async () => ({ account: {} })),
    closeAccount: vi.fn(async () => undefined),
    renameGroup: vi.fn(async () => undefined),
    deleteGroup: vi.fn(async () => undefined),
    renameCategory: vi.fn(async () => undefined),
    deleteCategory: vi.fn(async () => undefined),
  },
}));

import { api } from '../src/api/client.js';

const accounts = [
  { id: 'acc1', name: 'Courant', opening_balance_mins: 10000, position: 0, on_budget: true, closed_at: null },
];
const groups = [{ id: 'grp1', name: 'Vie courante', position: 0, deleted_at: null }];
const categories = [{ id: 'cat1', group_id: 'grp1', name: 'Courses', position: 0, deleted_at: null }];

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(api.listAccounts).mockResolvedValue({ accounts: [] });
  vi.mocked(api.listGroups).mockResolvedValue({ groups: [] });
  vi.mocked(api.listCategories).mockResolvedValue({ categories: [] });
});

describe('AccountsView — icônes et lisibilité (CR-4 FR-15)', () => {
  it('remplace les boutons texte par des boutons icônes avec aria-label', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue({ accounts });
    vi.mocked(api.listGroups).mockResolvedValue({ groups });
    vi.mocked(api.listCategories).mockResolvedValue({ categories });
    const wrapper = mount(AccountsView);
    await flushPromises();

    // aucun bouton texte d'action sur cette vue
    const texts = wrapper.findAll('button').map((b) => b.text());
    expect(texts).not.toContain('Renommer');
    expect(texts).not.toContain('Clôturer');
    expect(texts).not.toContain('Supprimer');
    expect(texts).not.toContain('Ajouter');

    // actions en icônes avec aria-label
    expect(wrapper.find('button[aria-label="Renommer le compte Courant"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Clôturer le compte Courant"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Renommer le groupe Vie courante"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Supprimer le groupe Vie courante"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Renommer l\'enveloppe Courses"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Supprimer l\'enveloppe Courses"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Ajouter un compte"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Ajouter un groupe"]').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Ajouter une enveloppe à Vie courante"]').exists()).toBe(true);

    // badge de comptage des enveloppes (pluriel correct)
    expect(wrapper.text()).toContain('1 enveloppe');
    expect(wrapper.text()).not.toContain('1 enveloppes');
  });

  it('créer un compte affiche le message de succès et appelle l\'API', async () => {
    const wrapper = mount(AccountsView);
    await flushPromises();

    await wrapper.find('#acc-name').setValue('Courant');
    await wrapper.find('button[aria-label="Ajouter un compte"]').trigger('submit');
    await flushPromises();

    expect(api.createAccount).toHaveBeenCalledWith({ name: 'Courant', opening_balance_mins: 0, bank_id: null });
    expect(wrapper.text()).toContain('Compte « Courant » ajouté');
  });

  it('créer un compte avec un identifiant bancaire l\'envoie à l\'API', async () => {
    const wrapper = mount(AccountsView);
    await flushPromises();
    await wrapper.find('#acc-name').setValue('LCL');
    await wrapper.find('#acc-bank-id').setValue('12345678901');
    await wrapper.find('button[aria-label="Ajouter un compte"]').trigger('submit');
    await flushPromises();
    expect(api.createAccount).toHaveBeenCalledWith({ name: 'LCL', opening_balance_mins: 0, bank_id: '12345678901' });
  });

  it('clôturer un compte appelle l\'API', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue({ accounts });
    const wrapper = mount(AccountsView);
    await flushPromises();

    await wrapper.find('button[aria-label="Clôturer le compte Courant"]').trigger('click');
    await flushPromises();

    expect(api.closeAccount).toHaveBeenCalled();
  });
});