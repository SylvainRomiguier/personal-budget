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
    getNetWorth: vi.fn(async () => ({ months: [], totals: { assets_mins: 0, debts_mins: 0, net_worth_mins: 0 } })),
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
  vi.mocked(api.getNetWorth).mockResolvedValue({ months: [], totals: { assets_mins: 0, debts_mins: 0, net_worth_mins: 0 } });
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

describe('ReportView — barre d’onglets YNAB4 + Valeur nette (SPEC.md)', () => {
  function tabButton(wrapper: ReturnType<typeof mount>, label: string) {
    return wrapper.findAll('[role="tab"]').find((b) => b.text() === label)!;
  }

  it('affiche les 5 onglets, onglet 1 par défaut, stubs « à venir »', async () => {
    const wrapper = mount(ReportView);
    await flushPromises();

    const labels = wrapper.findAll('[role="tab"]').map((b) => b.text());
    expect(labels).toEqual([
      'Dépenses par catégorie',
      'Dépenses par bénéficiaire',
      'Tendances des dépenses',
      'Revenus v. Dépenses',
      'Valeur nette',
    ]);
    expect(wrapper.text()).toContain('Dépenses par enveloppe'); // onglet 1 actif par défaut

    await tabButton(wrapper, 'Tendances des dépenses').trigger('click');
    expect(wrapper.text()).toContain('À venir');
  });

  it('onglet Valeur nette : filtre, légende, chart SVG et table sombre comme la reference', async () => {
    vi.mocked(api.getNetWorth).mockResolvedValue({
      months: [
        { month: '2025-01', assets_mins: 12000, debts_mins: 3000, net_worth_mins: 9000 },
        { month: '2025-02', assets_mins: 13000, debts_mins: 3000, net_worth_mins: 10000 },
      ],
      totals: { assets_mins: 13000, debts_mins: 3000, net_worth_mins: 10000 },
    });
    vi.mocked(api.listAccounts).mockResolvedValue({
      accounts: [
        { id: 'a1', name: 'Courant', opening_balance_mins: 0, position: 0, on_budget: true, bank_id: null, closed_at: null },
        { id: 'a2', name: 'Credit', opening_balance_mins: 0, position: 1, on_budget: false, bank_id: null, closed_at: null },
      ],
    });

    const wrapper = mount(ReportView);
    await flushPromises();
    await tabButton(wrapper, 'Valeur nette').trigger('click');
    await flushPromises();

    // appel API avec les défauts (pas de bornes, tous les comptes)
    expect(api.getNetWorth).toHaveBeenCalledTimes(1);

    // panneau de filtres : catégories/bénéficiaires grisés, liens actifs
    expect(wrapper.text()).toContain('Toutes les catégories');
    expect(wrapper.text()).toContain('Tous les bénéficiaires');
    expect(wrapper.text()).toContain('Comptes sélectionnés…');

    // légende : 3 valeurs grasses
    const strongs = wrapper.findAll('.rn-legend-item strong').map((s) => s.text());
    expect(strongs).toEqual(['30,00 €', '130,00 €', '100,00 €']);

    // chart SVG : 2 mois × 2 barres + ligne + aire
    expect(wrapper.find('svg.nw-chart').exists()).toBe(true);
    expect(wrapper.findAll('svg rect.nw-debt')).toHaveLength(2);
    expect(wrapper.findAll('svg rect.nw-asset')).toHaveLength(2);
    expect(wrapper.find('svg polyline.nw-line').exists()).toBe(true);
    expect(wrapper.find('svg path.nw-area').exists()).toBe(true);

    // table sombre mois par mois + triangles de tendance
    const rows = wrapper.findAll('.rn-months tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.text()).toContain('janvier 2025');
    expect(rows[0]!.text()).toContain('90,00 €');
    expect(rows[1]!.find('.rn-tri--up').exists()).toBe(true); // hausse vs mois précédent
    expect(rows[0]!.find('.rn-tri--flat').exists()).toBe(true); // premier mois

    // filtres période remplis depuis la série (façon reference)
    const months = wrapper.findAll('input[type="month"]');
    expect((months[0]!.element as HTMLInputElement).value).toBe('2025-01');
    expect((months[1]!.element as HTMLInputElement).value).toBe('2025-02');
  });

  it('filtre comptes : modale groupée triée, case de groupe indéterminée, engagement sur « Terminé »', async () => {
    vi.mocked(api.listAccounts).mockResolvedValue({
      accounts: [
        { id: 'a1', name: 'Courant', opening_balance_mins: 0, position: 0, on_budget: true, bank_id: null, closed_at: null },
        { id: 'a2', name: 'Credit', opening_balance_mins: 0, position: 1, on_budget: false, bank_id: null, closed_at: null },
        { id: 'a3', name: 'Amundi', opening_balance_mins: 0, position: 2, on_budget: true, bank_id: null, closed_at: null },
      ],
    });
    const wrapper = mount(ReportView);
    await flushPromises();
    await tabButton(wrapper, 'Valeur nette').trigger('click');
    await flushPromises();
    vi.mocked(api.getNetWorth).mockClear();

    // ouvre la modale : groupes catégorisés comme la sidebar YNAB4
    await wrapper.find('.rn-link').trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('Comptes du budget');
    expect(wrapper.text()).toContain('Comptes hors budget');

    // décoche « Amundi » (1er compte du groupe budget, tri alphabétique) → case du groupe indéterminée
    await wrapper.findAll('.rn-pick-account input[type="checkbox"]')[0]!.trigger('change');
    expect((wrapper.find('.rn-pick-group-label input').element as HTMLInputElement).indeterminate).toBe(true);

    // rien n'est envoyé avant « Terminé » (engagement différé façon YNAB4)
    expect(api.getNetWorth).not.toHaveBeenCalled();
    await wrapper.findAll('.modal-actions button').find((b) => b.text() === 'Terminé')!.trigger('click');
    await flushPromises();

    expect(api.getNetWorth).toHaveBeenCalledTimes(1);
    const filter = vi.mocked(api.getNetWorth).mock.calls[0]![0]!;
    expect(filter.accounts).toEqual(['a1', 'a2']);
  });
});