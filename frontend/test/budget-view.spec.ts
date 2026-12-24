import { vi, beforeEach, afterEach, describe, it, expect } from 'vitest';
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
    createCategory: vi.fn(async () => ({ category: {} })),
    createGroup: vi.fn(async () => ({ group: {} })),
    renameCategory: vi.fn(async () => undefined),
    renameGroup: vi.fn(async () => undefined),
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
  income_this_mins: number;
  income_next_mins: number;
  uncategorized_count: number;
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
  return {
    month,
    totals: { income_mins: 0, allocated_mins: 0, ready_to_assign_mins: 0 },
    income_this_mins: 0,
    income_next_mins: 0,
    uncategorized_count: 0,
    groups: [],
  };
}

let monthData: Record<string, MonthFixture> = {};

function withAllocations(month: string, allocated: Record<string, number>, spent: Record<string, number> = {}, balance: Record<string, number> = {}): MonthFixture {
  return {
    month,
    totals: { income_mins: 0, allocated_mins: 0, ready_to_assign_mins: 0 },
    income_this_mins: 0,
    income_next_mins: 0,
    uncategorized_count: 0,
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
  localStorage.clear();
  vi.mocked(api.setAllocations).mockClear();
  vi.mocked(api.getBudget).mockClear();
  monthData = {};
  vi.mocked(api.listGroups).mockResolvedValue({ groups });
  vi.mocked(api.listCategories).mockResolvedValue({ categories });
});

describe('BudgetView — densité partagée (budget-density)', () => {
  it('le bouton Densité bascule la classe dense de la grille et persiste pb.density', async () => {
    const wrapper = await mountView();
    expect(wrapper.find('table.ynab-grid').classes()).not.toContain('dense');
    await wrapper.findAll('.toolbar-controls button').find((b) => b.text() === 'Densité')!.trigger('click');
    await flushPromises();
    expect(wrapper.find('table.ynab-grid').classes()).toContain('dense');
    expect(localStorage.getItem('pb.density')).toBe('1');
  });

  it('pb.density persistée par le registre est appliquée à la grille au chargement', async () => {
    localStorage.setItem('pb.density', '1');
    const wrapper = await mountView();
    expect(wrapper.find('table.ynab-grid').classes()).toContain('dense');
  });
});

describe('BudgetView — libellés tronqués (budget-ellipsis)', () => {
  it('les libellés enveloppe et groupe portent le nom complet en :title', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    const groupLabel = wrapper.find('tr.group-row .label-link');
    expect(groupLabel.attributes('title')).toBe('Vie courante');
    const catLabel = wrapper.findAll('.label-link').find((b) => b.text() === 'Courses');
    expect(catLabel).toBeDefined();
    expect(catLabel!.attributes('title')).toBe('Courses');
  });
});

describe('BudgetView — grille YNAB glissante (13 mois)', () => {
  it('les montants nuls du corps affichent « - » (UX-B5) : Budgetisé, Dépenses, Solde, lignes de groupe', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {}); // tout à 0
    const wrapper = await mountView();
    // input Budgetisé : « - » au repos (pas « 0,00 »)
    const input = wrapper.find(`input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`);
    expect((input.element as HTMLInputElement).value).toBe('-');
    // ligne d'enveloppe : Dépenses et Solde du mois ciblé (1ʳᵉ colonne de mois) en « - »
    const catRow = wrapper.findAll('tbody tr')[1]!; // première ligne d'enveloppe
    const nums = catRow.findAll('td.num');
    expect(nums[1]!.text()).toBe('-'); // Dépenses CURRENT
    expect(nums[2]!.text()).toBe('-'); // Solde CURRENT
    // ligne de groupe : les trois colonnes du mois ciblé en « - »
    const groupRow = wrapper.find('tbody tr.group-row');
    expect(groupRow.findAll('td.num').slice(0, 3).map((td) => td.text())).toEqual(['-', '-', '-']);
    // les synthèses d'en-tête de mois gardent les valeurs exactes (0,00 €)
    expect(wrapper.text()).toContain(formatMins(0));
  });

  it('affiche 13 colonnes mois avec en-têtes français Budgetisé/Dépenses/Solde', async () => {
    const wrapper = await mountView();
    expect(wrapper.findAll('.month-label')).toHaveLength(13);
    const text = wrapper.text();
    expect(text).toContain('Budgetisé');
    expect(text).toContain('Dépenses');
    expect(text).toContain('Solde');
    // CR-1 : le mois courant est la première colonne (gauche), les 12 mois suivants à droite
    const labels = wrapper.findAll('.month-label').map((l) => l.text());
    expect(labels[0]).toBe(shortMonthLabel(CURRENT));
    expect(labels[12]).toBe(shortMonthLabel(shiftMonth(CURRENT, 12)));
  });

  it('affiche les Dépenses en négatif et le Solde chaîné (balance_mins)', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, { cat1: 40000 }, { cat1: 15000 }, { cat1: 25000 });
    const wrapper = await mountView();
    const text = wrapper.text();
    expect(text).toContain(formatMins(-15000)); // Dépenses négatif
    expect(text).toContain(formatMins(25000)); // Solde chaîné
  });

  it('la ligne « Sur-dépensé en … » suit les soldes négatifs (YNAB4), pas spent−alloué', async () => {
    // spent > allocated mais soldes à 0 : YNAB4 affiche -0,00 (pas le dépassement mensuel).
    monthData[PREV] = withAllocations(PREV, { cat1: 10000 }, { cat1: 50000 });
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    const line = wrapper.findAll('.hdr-line').find((l) => l.text().includes('Sur-dépensé en'));
    expect(line).toBeDefined();
    expect(line!.text()).toContain(formatMins(0));
    expect(line!.text()).not.toContain(formatMins(-40000));

    // Un solde négatif donne un « overspent » négatif (somme des soldes négatifs).
    monthData[PREV] = withAllocations(PREV, {}, {}, { cat1: -30000 });
    const wrapper2 = await mountView();
    const line2 = wrapper2.findAll('.hdr-line').find((l) => l.text().includes('Sur-dépensé en'));
    expect(line2!.text()).toContain(formatMins(-30000));
  });

  it('en-têtes de mois 100 % français (UX-B1) : plus aucune chaîne anglaise visible', async () => {
    // Revenus positifs sur M−1 → report cumulatif positif (« Disponible à budgéter »)
    // et mois suivants à charge négative (« Sur-budgeté en … »).
    monthData[PREV] = withAllocations(PREV, { cat1: 5000 });
    monthData[PREV].income_this_mins = 50000;
    monthData[CURRENT] = withAllocations(CURRENT, { cat1: 10000 });
    const wrapper = await mountView();
    const text = wrapper.text();
    expect(text).toContain('Non budgété en');
    expect(text).toContain('Sur-budgeté en');
    expect(text).toContain('Sur-dépensé en');
    expect(text).toContain('Revenus de');
    expect(text).toContain('Budgété en');
    expect(text).toContain('Disponible à budgéter');
    for (const en of ['Overbudgeted', 'Not Budgeted', 'Overspent', 'Income for', 'Budgeted in', 'Available to Budget']) {
      expect(text).not.toContain(en);
    }
  });

  it('alerte visuellement quand le RTA d\'un mois est négatif (sans blocage)', async () => {
    const f = withAllocations(CURRENT, { cat1: 80000 });
    f.income_this_mins = 50000;
    f.totals = { income_mins: 50000, allocated_mins: 80000, ready_to_assign_mins: -30000 };
    monthData[CURRENT] = f;
    const wrapper = await mountView();
    expect(wrapper.text()).toContain(formatMins(-30000));
    expect(wrapper.find('.hdr-line.carry-bottom.negative').exists()).toBe(true);
  });
});

describe('BudgetView — carry-over du mois précédent (FR-4/CR-2)', () => {
  it('la boîte de dialogue confirme puis persiste immédiatement ; Annuler ne touche à rien', async () => {
    monthData[PREV] = withAllocations(PREV, { cat1: 40000, cat2: 10000 });
    monthData[CURRENT] = withAllocations(CURRENT, {}); // lignes présentes dans la grille
    const wrapper = await mountView();
    // Le libellé nomme la SOURCE (mois précédent) puis la destination : pas d'ambiguïté.
    const carry = `button[aria-label="Reprendre le budget de ${shortMonthLabel(PREV)} dans ${shortMonthLabel(CURRENT)}"]`;

    await wrapper.find(carry).trigger('click');
    await flushPromises();
    expect(wrapper.find('.modal-backdrop').exists()).toBe(true);

    // Annuler : aucun PUT, aucun préremplissage
    await wrapper.find('.modal-actions button.secondary').trigger('click');
    await flushPromises();
    expect(wrapper.find('.modal-backdrop').exists()).toBe(false);
    expect(api.setAllocations).not.toHaveBeenCalled();
    const untouched = wrapper.find(`input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`);
    expect((untouched.element as HTMLInputElement).value).toBe('-'); // UX-B5 : zéro → « - »

    // Confirmer : buffer prérempli et PUT immédiat (plus de bouton « Enregistrer »)
    await wrapper.find(carry).trigger('click');
    await flushPromises();
    await wrapper.find('.modal-actions button:not(.secondary)').trigger('click');
    await flushPromises();
    expect(wrapper.find(`button[aria-label^="Enregistrer"]`).exists()).toBe(false);
    expect(api.setAllocations).toHaveBeenCalledTimes(1);
    const [month, allocations] = vi.mocked(api.setAllocations).mock.calls[0]!;
    expect(month).toBe(CURRENT);
    expect(allocations).toEqual([
      { category_id: 'cat1', allocated_mins: 40000 },
      { category_id: 'cat2', allocated_mins: 10000 },
    ]);
  });

  it('blur d\'un input Budgetisé persiste le mois sans bouton « Enregistrer » (CR-2 FR-8)', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    expect(wrapper.find(`button[aria-label^="Enregistrer"]`).exists()).toBe(false);
    const sel = `input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`;
    const input = wrapper.find(sel);
    (input.element as HTMLInputElement).value = '100';
    await input.trigger('input');
    await wrapper.find(sel).trigger('blur');
    await flushPromises();
    expect(api.setAllocations).toHaveBeenCalledTimes(1);
    const [month, allocations] = vi.mocked(api.setAllocations).mock.calls[0]!;
    expect(month).toBe(CURRENT);
    expect(allocations).toEqual([
      { category_id: 'cat1', allocated_mins: 10000 },
      { category_id: 'cat2', allocated_mins: 0 },
    ]);
  });

  it('propage le solde chaîné aux mois suivants dès l\'enregistrement (réactivité)', async () => {
    const next = shiftMonth(CURRENT, 1);
    monthData[CURRENT] = withAllocations(CURRENT, {});
    monthData[next] = withAllocations(next, {});
    const wrapper = await mountView();
    expect(wrapper.text()).not.toContain(formatMins(30000));
    vi.mocked(api.setAllocations).mockImplementationOnce(async (m: string) => {
      monthData[shiftMonth(m, 1)] = withAllocations(shiftMonth(m, 1), { cat1: 30000 }, {}, { cat1: 30000 });
      return null as never;
    });
    const sel = `input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`;
    (wrapper.find(sel).element as HTMLInputElement).value = '300';
    await wrapper.find(sel).trigger('input');
    await wrapper.find(sel).trigger('blur');
    await flushPromises();
    expect(api.setAllocations).toHaveBeenCalledTimes(1);
    // La colonne du mois suivant affiche désormais le solde chaîné recalculé par le serveur.
    expect(wrapper.text()).toContain(formatMins(30000));
  });

  it('la ligne « … in [M−1] » de la première colonne charge aussi M−2 (income next)', async () => {
    const m1 = shiftMonth(CURRENT, -1);
    const m2 = shiftMonth(CURRENT, -2);
    monthData[m1] = withAllocations(m1, {});
    monthData[m2] = withAllocations(m2, {});
    monthData[m2].income_next_mins = 70000;
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    // Ligne 1 de la première colonne = notBudgeted(M−1) = this(M−1) + next(M−2) − budgeted(M−1).
    expect(wrapper.text()).toContain(formatMins(70000));
  });

  it('mois précédent vide : message d\'info, aucune boîte de dialogue', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {}); // lignes présentes, tout à 0
    const wrapper = await mountView();
    await wrapper.find(`button[aria-label="Reprendre le budget de ${shortMonthLabel(PREV)} dans ${shortMonthLabel(CURRENT)}"]`).trigger('click');
    await flushPromises();
    expect(wrapper.find('.alert.info').text()).toContain('Aucune allocation le mois précédent');
    expect(wrapper.find('.modal-backdrop').exists()).toBe(false);
    const input = wrapper.find(`input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`);
    expect((input.element as HTMLInputElement).value).toBe('-'); // UX-B5 : zéro → « - »
  });
});

describe('BudgetView — navigation glissante et mois ciblé (FR-6)', () => {
  it('la flèche ▶ de la barre de mois décale la fenêtre d\'un mois', async () => {
    const wrapper = await mountView();
    expect(vi.mocked(api.getBudget).mock.calls.map((c) => c[0])).toContain(CURRENT);
    await wrapper.find('button[aria-label="Mois suivant"]').trigger('click');
    await flushPromises();
    const called = vi.mocked(api.getBudget).mock.calls.map((c) => c[0]);
    expect(called).toContain(shiftMonth(CURRENT, 1));
    expect(called).toContain(shiftMonth(CURRENT, 13));
  });

  it('cliquer un en-tête de mois le cible (mise en évidence YNAB)', async () => {
    const wrapper = await mountView();
    const other = shiftMonth(CURRENT, 1);
    await wrapper.findAll('.month-label').at(1)!.trigger('click');
    await flushPromises();
    const focused = wrapper.findAll('th.focused-month');
    expect(focused).toHaveLength(1);
    expect(focused[0]!.text()).toContain(shortMonthLabel(other));
  });
});

describe('BudgetView — barre de mois : clic = première colonne, flèches = 1 mois (fix/budget-month-scroll)', () => {
  const JUNE = '2026-06'; // juin 2026 — horloge fixée pour le déterminisme

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 5, 15));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('cliquer un onglet déjà visible dans la fenêtre le place en première colonne (R1)', async () => {
    const wrapper = await mountView();
    expect(wrapper.findAll('.month-label')[0].text()).toBe(shortMonthLabel(JUNE));

    const sept = wrapper.findAll('button.month-tab').find((b) => b.text() === shortMonthLabel('2026-09').split(' ')[0])!;
    await sept.trigger('click');
    await flushPromises();

    const labels = wrapper.findAll('.month-label').map((l) => l.text());
    expect(labels).toHaveLength(13);
    expect(labels[0]).toBe(shortMonthLabel('2026-09'));
    expect(labels[12]).toBe(shortMonthLabel('2027-09'));
    const called = vi.mocked(api.getBudget).mock.calls.map((c) => c[0]);
    expect(called).toContain('2026-09');
    expect(called).toContain('2027-09');
  });

  it('cliquer un onglet hors fenêtre déplace aussi la fenêtre sur ce mois', async () => {
    const wrapper = await mountView();
    const jan = wrapper.findAll('button.month-tab').find((b) => b.text() === shortMonthLabel('2026-01').split(' ')[0])!;
    await jan.trigger('click');
    await flushPromises();
    const labels = wrapper.findAll('.month-label').map((l) => l.text());
    expect(labels[0]).toBe(shortMonthLabel('2026-01'));
    expect(labels[12]).toBe(shortMonthLabel('2027-01'));
  });

  it('les flèches ◀ ▶ de la barre de mois glissent d\'un mois, pas d\'un an', async () => {
    const wrapper = await mountView();
    expect(wrapper.findAll('.month-label')[0].text()).toBe(shortMonthLabel(JUNE));

    await wrapper.find('button[aria-label="Mois suivant"]').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.month-label')[0].text()).toBe(shortMonthLabel('2026-07'));

    await wrapper.find('button[aria-label="Mois précédent"]').trigger('click');
    await flushPromises();
    expect(wrapper.findAll('.month-label')[0].text()).toBe(shortMonthLabel(JUNE));
  });

  it('franchir une frontière d\'année met à jour la cellule d\'année et les onglets', async () => {
    const wrapper = await mountView();
    expect(wrapper.find('.year-cell').text()).toBe('2026');
    for (let i = 0; i < 7; i++) {
      await wrapper.find('button[aria-label="Mois suivant"]').trigger('click');
      await flushPromises();
    }
    expect(wrapper.find('.year-cell').text()).toBe('2027');
    expect(wrapper.findAll('button.month-tab')).toHaveLength(12);
    expect(wrapper.findAll('.month-label')[0].text()).toBe(shortMonthLabel('2027-01'));
  });

  it('la toolbar ne contient plus de boutons ‹ › ; le titre de plage reste', async () => {
    const wrapper = await mountView();
    expect(wrapper.find('.month-nav button').exists()).toBe(false);
    const h1 = wrapper.find('.month-nav h1').text();
    expect(h1).toContain(shortMonthLabel(JUNE));
    expect(h1).toContain(shortMonthLabel('2027-06'));
  });

  it('glisser loin ne vide jamais la grille (mois ciblé replié dans la fenêtre)', async () => {
    for (let i = 0; i <= 20; i++) {
      const m = shiftMonth(JUNE, i);
      monthData[m] = withAllocations(m, { cat1: 100 });
    }
    const wrapper = await mountView();
    expect(wrapper.findAll('.label-link').length).toBeGreaterThan(0);

    for (let i = 0; i < 14; i++) {
      await wrapper.find('button[aria-label="Mois suivant"]').trigger('click');
      await flushPromises();
    }
    expect(wrapper.findAll('.month-label')[0].text()).toBe(shortMonthLabel(shiftMonth(JUNE, 14)));
    expect(wrapper.findAll('.label-link').length).toBeGreaterThan(0);
  });
});

describe('BudgetView — saisie multi-chiffres des montants Budgetisé (UX-1)', () => {
  it('conserve le texte brut pendant la frappe puis formate au blur', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    const sel = `input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`;

    for (const raw of ['1', '10', '100', '1000']) {
      const input = wrapper.find(sel);
      (input.element as HTMLInputElement).value = raw;
      await input.trigger('input');
      expect((wrapper.find(sel).element as HTMLInputElement).value).toBe(raw);
    }

    await wrapper.find(sel).trigger('blur');
    expect((wrapper.find(sel).element as HTMLInputElement).value).toBe(formatMins(100000).replace(' €', ''));
    // le total du groupe suit la valeur formatée
    expect(wrapper.text()).toContain(formatMins(100000));
  });

  it('Entrée valide la saisie Budgetisé : normalisation + persistance du mois (UX-B4)', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    const sel = `input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`;
    const input = wrapper.find(sel);
    // Le mock reflète la persistance (pattern de la suite « réactivité ») : après
    // persistMonth, le rechargement du mois rend la valeur normalisée, pas l'ancien snapshot.
    vi.mocked(api.setAllocations).mockImplementationOnce(
      async (m: string, allocations: Array<{ category_id: string; allocated_mins: number }>) => {
        monthData[m] = withAllocations(
          m,
          Object.fromEntries(allocations.map((a) => [a.category_id, a.allocated_mins])),
        );
        return null as never;
      },
    );
    (input.element as HTMLInputElement).value = '100';
    await input.trigger('input');
    await input.trigger('keyup.enter');
    await flushPromises();
    // persistance immédiate, comme au blur (CR-2 FR-8)
    expect(api.setAllocations).toHaveBeenCalledTimes(1);
    const [month, allocations] = vi.mocked(api.setAllocations).mock.calls[0]!;
    expect(month).toBe(CURRENT);
    expect(allocations).toEqual([
      { category_id: 'cat1', allocated_mins: 10000 },
      { category_id: 'cat2', allocated_mins: 0 },
    ]);
    // valeur normalisée après Entrée (même rendu qu'au blur)
    expect((wrapper.find(sel).element as HTMLInputElement).value).toBe('100,00');
  });

  it('une frappe invalide retombe sur « - » au blur (UX-B5, grammaire FR-1)', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    const sel = `input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`;
    const input = wrapper.find(sel);
    (input.element as HTMLInputElement).value = '12,345';
    await input.trigger('input');
    await wrapper.find(sel).trigger('blur');
    expect((wrapper.find(sel).element as HTMLInputElement).value).toBe('-');
  });
});

describe('BudgetView — CR-5 : recherche, repli, édition inline, modale d\'ajout', () => {
  it('la recherche filtre les lignes d\'enveloppes par label', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, { cat1: 1000 });
    const wrapper = await mountView();
    expect(wrapper.text()).toContain('Courses');
    await wrapper.find('input[aria-label="Rechercher une enveloppe"]').setValue('lois');
    expect(wrapper.text()).toContain('Loisirs');
    expect(wrapper.text()).not.toContain('Courses');
    // le groupe reste visible car au moins une enveloppe correspond (A1)
    expect(wrapper.text()).toContain('Vie courante');
  });

  it('le chevron d\'un groupe replie puis déplie ses enveloppes', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    const input = `input[aria-label="Allocation de Courses (${shortMonthLabel(CURRENT)})"]`;
    expect(wrapper.find(input).exists()).toBe(true);
    await wrapper.find('button[aria-label="Replier le groupe Vie courante"]').trigger('click');
    expect(wrapper.find(input).exists()).toBe(false);
    expect(wrapper.find('button[aria-label="Déplier le groupe Vie courante"]').exists()).toBe(true);
    await wrapper.find('button[aria-label="Déplier le groupe Vie courante"]').trigger('click');
    expect(wrapper.find(input).exists()).toBe(true);
  });

  it('cliquer un label d\'enveloppe ouvre l\'édition inline ; Entrée renomme', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    // premier label-link = groupe, second = première enveloppe
    await wrapper.findAll('.label-link').at(1)!.trigger('click');
    const input = wrapper.find('input[aria-label="Nouveau nom pour Courses"]');
    expect(input.exists()).toBe(true);
    await input.setValue('Courses 2');
    await input.trigger('keyup.enter');
    await flushPromises();
    expect(api.renameCategory).toHaveBeenCalledWith('cat1', 'Courses 2');
  });

  it('cliquer un label de groupe ouvre l\'édition inline ; Entrée renomme', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    await wrapper.findAll('.label-link').at(0)!.trigger('click');
    const input = wrapper.find('input[aria-label="Nouveau nom du groupe"]');
    expect(input.exists()).toBe(true);
    await input.setValue('Vie commune');
    await input.trigger('keyup.enter');
    await flushPromises();
    expect(api.renameGroup).toHaveBeenCalledWith('grp1', 'Vie commune');
  });

  it('la modale « Ajouter une enveloppe » crée une enveloppe dans un groupe existant', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    await wrapper.findAll('button').find((b) => b.text() === '+ Ajouter une enveloppe')!.trigger('click');
    expect(wrapper.find('.modal-backdrop').exists()).toBe(true);
    await wrapper.find('#add-cat-name').setValue('Courses');
    await wrapper.find('form.modal-body button[type="submit"]').trigger('submit');
    await flushPromises();
    expect(api.createCategory).toHaveBeenCalledWith({ group_id: 'grp1', name: 'Courses' });
    expect(wrapper.find('.modal-backdrop').exists()).toBe(false);
    expect(wrapper.find('.alert.info').text()).toContain('Enveloppe « Courses » ajoutée');
  });

  it('la modale crée aussi un nouveau groupe quand « Nouveau groupe… » est choisi', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, {});
    const wrapper = await mountView();
    await wrapper.findAll('button').find((b) => b.text() === '+ Ajouter une enveloppe')!.trigger('click');
    await wrapper.find('#add-group').setValue('__new__');
    expect(wrapper.find('#add-group-name').exists()).toBe(true);
    await wrapper.find('#add-group-name').setValue('Transport');
    await wrapper.find('#add-cat-name').setValue('Essence');
    vi.mocked(api.listGroups).mockResolvedValue({
      groups: [...groups, { id: 'grp2', name: 'Transport', position: 1, deleted_at: null }],
    });
    await wrapper.find('form.modal-body button[type="submit"]').trigger('submit');
    await flushPromises();
    expect(api.createGroup).toHaveBeenCalledWith('Transport');
    expect(api.createCategory).toHaveBeenCalledWith({ group_id: 'grp2', name: 'Essence' });
  });

  it('n\'affiche plus de ligne TOTAL en pied de grille (UX-B3)', async () => {
    monthData[CURRENT] = withAllocations(CURRENT, { cat1: 40000 }, { cat1: 15000 });
    const wrapper = await mountView();
    expect(wrapper.find('tfoot').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('TOTAL');
  });
});

describe('BudgetView — CR-1 : formulaire de déplacement supprimé', () => {
  it('ne rend aucun contrôle du formulaire de déplacement entre enveloppes', async () => {
    const wrapper = await mountView();
    expect(wrapper.find('#tr-source').exists()).toBe(false);
    expect(wrapper.find('#tr-target').exists()).toBe(false);
    expect(wrapper.find('#tr-amount').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Transférer');
    expect(wrapper.text()).not.toContain("Déplacer de l'argent");
  });
});