/**
 * Tests du registre YNAB4 (/compte/:id) — SPEC.md C2/C3/C4 :
 * filtres toolbar, édition en place, brouillon (création), suppression confirmée.
 */
import { vi, beforeEach, describe, it, expect } from 'vitest';
import { mount, flushPromises, type DOMWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import RegisterView from '../src/views/RegisterView.vue';
import { currentMonthKey, shiftMonth } from '../src/utils/dates.js';
import type { Transaction } from '../src/api/types.js';

// B1 : le registre testé bascule entre comptes via des params mutables.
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
  },
}));

import { api } from '../src/api/client.js';

const accounts = [
  { id: 'acc1', name: 'Courant', opening_balance_mins: 0, position: 0, on_budget: true, closed_at: null },
  { id: 'acc2', name: 'Épargne', opening_balance_mins: 0, position: 1, on_budget: true, closed_at: null },
];
const groups = [{ id: 'grp1', name: 'Vie courante', position: 0, deleted_at: null }];
const categories = [{ id: 'cat1', group_id: 'grp1', name: 'Courses', position: 0, deleted_at: null }];

const thisMonth = currentMonthKey();
const lastMonth = shiftMonth(thisMonth, -1);

const transactions: Transaction[] = [
  { id: 't1', account_id: 'acc1', category_id: 'cat1', transfer_account_id: null, date: `${thisMonth}-15`, amount_mins: -2500, type: 'expense', note: 'restaurant', payee: 'Carrefour', cleared: true, created_at: '', updated_at: '' },
  { id: 't2', account_id: 'acc1', category_id: null, transfer_account_id: 'acc2', date: `${thisMonth}-01`, amount_mins: 5000, type: 'transfer', note: null, payee: null, cleared: true, created_at: '', updated_at: '' },
  { id: 't3', account_id: 'acc1', category_id: null, transfer_account_id: null, date: `${lastMonth}-20`, amount_mins: 1000, type: 'income', note: null, payee: 'Salaire', cleared: false, created_at: '', updated_at: '' },
  { id: 't4', account_id: 'acc2', category_id: 'cat1', transfer_account_id: null, date: `${thisMonth}-10`, amount_mins: -500, type: 'expense', note: null, payee: 'Autre compte', cleared: true, created_at: '', updated_at: '' },
];

beforeEach(() => {
  setActivePinia(createPinia());
  routeParams.id = 'acc1';
  vi.mocked(api.listAccounts).mockResolvedValue({ accounts });
  vi.mocked(api.listGroups).mockResolvedValue({ groups });
  vi.mocked(api.listCategories).mockResolvedValue({ categories });
  vi.mocked(api.listTransactions).mockResolvedValue({ transactions });
  vi.mocked(api.createTransaction).mockResolvedValue({ transaction: {} as Transaction });
  vi.mocked(api.patchTransaction).mockResolvedValue({ transaction: {} as Transaction });
  vi.mocked(api.deleteTransaction).mockResolvedValue(undefined);
});

/**
 * SPEC F3 — interaction avec un combobox fuzzy du registre : focus (ouvre le
 * dropdown), saisie d'une requête de filtre, puis Entrée sélectionne la première
 * correspondance. Le dropdown étant téléporté dans document.body, la sélection
 * passe par le clavier (pas de recherche d'option dans le wrapper).
 */
async function pickCombobox(input: DOMWrapper<Element>, query: string): Promise<void> {
  await input.trigger('focus');
  await flushPromises();
  if (query !== '') {
    (input.element as HTMLInputElement).value = query;
    await input.trigger('input');
    await flushPromises();
  }
  await input.trigger('keydown', { key: 'Enter' });
  await flushPromises();
}

/** Ouvre le combobox et sélectionne l'entrée « aucune sélection » (première de liste). */
async function pickEmptyEntry(input: DOMWrapper<Element>): Promise<void> {
  await input.trigger('focus');
  await flushPromises();
  await input.trigger('keydown', { key: 'ArrowDown' }); // active l'entrée « — enveloppe — »
  await input.trigger('keydown', { key: 'Enter' });
  await flushPromises();
}

describe('RegisterView — import relevé bancaire + fusion (SPEC §8)', () => {
  const bankExpense: Transaction = { id: 'b1', account_id: 'acc1', category_id: null, transfer_account_id: null, date: `${thisMonth}-10`, amount_mins: -1599, type: 'expense', note: null, payee: 'Prélèvement', cleared: false, source: 'bank', created_at: '', updated_at: '' };
  const manualExpense: Transaction = { id: 'm1', account_id: 'acc1', category_id: 'cat1', transfer_account_id: null, date: `${thisMonth}-11`, amount_mins: -1599, type: 'expense', note: null, payee: 'Prélèvement', cleared: true, source: 'manual', created_at: '', updated_at: '' };

  it('affiche le badge « à classer » sur une dépense bancaire sans enveloppe', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [bankExpense] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.text()).toContain('à classer');
  });

  it('n\'affiche pas le badge sur une dépense bancaire déjà classée', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [{ ...bankExpense, id: 'b2', category_id: 'cat1' }] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.text()).not.toContain('à classer');
  });

  it('affiche la colonne de fusion et désactive Fusionner sans sélection valide', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [manualExpense, bankExpense] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.find('th.merge-col').exists()).toBe(true);
    const btn = wrapper.find('button.merge-btn');
    expect(btn.exists()).toBe(true);
    expect((btn.element as HTMLButtonElement).disabled).toBe(true);
  });

  it('active puis déclenche Fusionner avec exactement 1 manuelle + 1 bancaire', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [manualExpense, bankExpense] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    const btn = wrapper.find('button.merge-btn');
    expect((btn.element as HTMLButtonElement).disabled).toBe(true);
    const checks = wrapper.findAll('td.merge-col input[type="checkbox"]');
    expect(checks).toHaveLength(2);
    await checks[0].setValue(true);
    await checks[1].setValue(true);
    await flushPromises();
    expect((btn.element as HTMLButtonElement).disabled).toBe(false);
    await btn.trigger('click');
    await flushPromises();
    expect(api.mergeTransactions).toHaveBeenCalledWith('m1', 'b1');
  });
});

describe('RegisterView — rendu et filtres toolbar (AC-2)', () => {
  it('affiche uniquement les transactions du compte, avec la colonne « Montant » fusionnée signée (SPEC C2)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const headers = wrapper.findAll('table.register thead th').map((th) => th.text());
    expect(headers).toContain('Montant'); // colonne fusionnée (AC2.2)
    expect(headers.join(' ')).not.toContain('Débit');
    const firstRow = wrapper.findAll('table.register tbody tr')[0]; // t1 (dépense -2500)
    expect(firstRow.text()).toContain('-25,00 €'); // montant signé négatif
    expect(wrapper.text()).toContain('50,00 €'); // transfert positif
    expect(wrapper.text()).toContain('→ Épargne'); // cellule transfert (AC-4.1)
  });

  it('la recherche filtre sur bénéficiaire et note (AC-2.1)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.find('input[type="search"]').setValue('Carrefour');
    await flushPromises();
    expect(wrapper.findAll('table.register tbody tr')).toHaveLength(1);
    await wrapper.find('input[type="search"]').setValue('saisie-inexistante');
    await flushPromises();
    expect(wrapper.findAll('table.register tbody tr')).toHaveLength(0);
    expect(wrapper.text()).toContain('Aucune');
  });

  it('le filtre de dates restreint aux mois choisis (AC-2.2) et le pied de page reste global (AC-2.3)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const select = wrapper.find('select[aria-label="Filtrer par date"]');
    await select.setValue('last');
    await flushPromises();
    expect(wrapper.findAll('table.register tbody tr')).toHaveLength(1); // t3 (mois dernier)
    // Pied de page inchangé par le filtre : t1 (-2500 réglé) + t2 (transfert sortant -5000 réglé) = -7500 ; t3 (+1000 non réglée).
    expect(wrapper.find('.footer-figures').text()).toContain('-75,00 €');
    expect(wrapper.find('.footer-figures').text()).toContain('10,00 €');
  });
});

describe('RegisterView — édition en place (AC-3.3)', () => {
  it('click → input, blur valide : patchTransaction reçoit le bénéficiaire', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr')[0]; // t1 (date la plus récente)
    await row.findAll('td.editable')[1].trigger('click'); // cellule Bénéficiaire
    const input = row.find('input[aria-label="Bénéficiaire"]');
    expect(input.exists()).toBe(true);
    expect(input.attributes('role')).toBe('combobox'); // saisie libre via FuzzyCombobox
    await input.trigger('focus');
    await flushPromises();
    await input.setValue('Nouveau bénéficiaire');
    await input.trigger('blur');
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t1', { payee: 'Nouveau bénéficiaire' });
    expect(row.find('input[aria-label="Bénéficiaire"]').exists()).toBe(false); // éditeur refermé
  });

  it('édition bénéficiaire : Entrée valide un texte libre sans correspondance', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr')[0];
    await row.findAll('td.editable')[1].trigger('click');
    const input = row.find('input[aria-label="Bénéficiaire"]');
    await input.trigger('focus');
    await flushPromises();
    await input.setValue('Boulangerie du coin');
    await input.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t1', { payee: 'Boulangerie du coin' });
  });

  it('montant : grandeur positive envoyée (le backend applique le signe)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr')[0];
    await row.findAll('td.editable')[4].trigger('click'); // cellule Débit
    const input = row.find('input[aria-label="Montant (€)"]');
    await input.setValue('42,50');
    await input.trigger('blur');
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t1', { amount_mins: 4250 });
  });

  it('montant invalide : message d\'erreur, l\'éditeur reste ouvert (AC-3.2)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr')[0];
    await row.findAll('td.editable')[4].trigger('click');
    const input = row.find('input[aria-label="Montant (€)"]');
    await input.setValue('abc');
    await input.trigger('blur');
    await flushPromises();
    expect(api.patchTransaction).not.toHaveBeenCalled();
    expect(wrapper.find('.alert.error').text()).toContain('montant valide');
    expect(row.find('input[aria-label="Montant (€)"]').exists()).toBe(true);
  });

  it('changement de type vers transfert : patch atomique avec destination (AC-3.4/AC-4)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr')[0];
    await row.findAll('td.editable')[2].trigger('click'); // cellule Enveloppe
    const typeSelect = row.find('select[aria-label="Type"]');
    await typeSelect.setValue('transfer');
    await typeSelect.trigger('change');
    await flushPromises();
    // Le combobox destination apparaît ; le commit n'a pas eu lieu (pas de changement contextuel).
    expect(row.find('input[aria-label="Compte destination"]').exists()).toBe(true);
    expect(api.patchTransaction).not.toHaveBeenCalled();
    // Avec une destination valide, le patch atomique part.
    await pickCombobox(row.find('input[aria-label="Compte destination"]'), 'é');
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t1', {
      type: 'transfer',
      category_id: null,
      transfer_account_id: 'acc2',
    });
  });

  it('retour à une dépense sans enveloppe (compte du budget) refusé (AC-3.2)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr')[0];
    await row.findAll('td.editable')[2].trigger('click');
    const catInput = row.find('input[aria-label="Enveloppe"]');
    expect(catInput.exists()).toBe(true);
    await pickEmptyEntry(catInput); // entrée « — enveloppe — » → aucune enveloppe → refus
    await flushPromises();
    expect(api.patchTransaction).not.toHaveBeenCalled();
    expect(wrapper.find('.alert.error').text()).toContain('enveloppe');
  });
});

describe('RegisterView — revenu catégorisable (enveloppe sur revenu)', () => {
  it('income : le sélecteur d\'enveloppe est proposé et le patch part avec category_id', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr').find((r) => r.text().includes('Salaire'));
    expect(row).toBeDefined();
    await row!.findAll('td.editable')[2].trigger('click'); // cellule Enveloppe
    const catInput = row!.find('input[aria-label="Enveloppe"]');
    expect(catInput.exists()).toBe(true);
    await pickCombobox(catInput, 'cour'); // filtre live → « Courses » ; Entrée sélectionne
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t3', { type: 'income', category_id: 'cat1', transfer_account_id: null });
  });

  it('income : le changement de type vers revenu expose le sélecteur d\'enveloppe (pas de destination)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr')[0]; // t1 (dépense)
    await row.findAll('td.editable')[2].trigger('click'); // cellule Enveloppe
    const typeSel = row.find('select[aria-label="Type"]');
    await typeSel.setValue('income');
    await typeSel.trigger('change');
    await flushPromises();
    expect(row.find('input[aria-label="Enveloppe"]').exists()).toBe(true);
    expect(row.find('input[aria-label="Compte destination"]').exists()).toBe(false);
    await pickCombobox(row.find('input[aria-label="Enveloppe"]'), 'cour');
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t1', { type: 'income', category_id: 'cat1', transfer_account_id: null });
  });

  const incomeT3 = (): Transaction => transactions.find((t) => t.id === 't3')!;

  it('income catégorisée : le nom de l\'enveloppe s\'affiche dans la cellule (et non « — »)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [{ ...incomeT3(), category_id: 'cat1' }] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr').find((r) => r.text().includes('Salaire'));
    expect(row!.text()).toContain('Courses');
    expect(row!.text()).not.toContain('—');
  });

  it('income sans enveloppe : la cellule affiche « — » (enveloppe optionnelle, FR-11)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [incomeT3()] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = wrapper.findAll('table.register tbody tr').find((r) => r.text().includes('Salaire'));
    expect(row!.text()).toContain('—');
  });

  it('brouillon revenu : l\'enveloppe choisie est envoyée', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.find('.add-transaction').trigger('click');
    await flushPromises();
    const draftRow = wrapper.find('tr.draft-row');
    await draftRow.find('select[aria-label="Type"]').setValue('income');
    await flushPromises();
    expect(draftRow.find('input[aria-label="Enveloppe"]').exists()).toBe(true);
    await draftRow.find('input[aria-label="Montant (€)"]').setValue('10,00');
    await pickCombobox(draftRow.find('input[aria-label="Enveloppe"]'), 'cour');
    await draftRow.find('button').trigger('click'); // Enregistrer
    await flushPromises();
    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createTransaction).mock.calls[0]![0]).toMatchObject({
      type: 'income',
      account_id: 'acc1',
      category_id: 'cat1',
      amount_mins: 1000,
    });
  });
});

describe('RegisterView — bénéficiaire libre (payee-fuzzy)', () => {
  it('la ligne brouillon propose un combobox libre « Bénéficiaire » et envoie le texte tapé', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.find('.add-transaction').trigger('click');
    await flushPromises();
    const draftRow = wrapper.find('tr.draft-row');
    const payee = draftRow.find('input[aria-label="Bénéficiaire"]');
    expect(payee.exists()).toBe(true);
    expect(payee.attributes('role')).toBe('combobox');
    await payee.trigger('focus');
    await flushPromises();
    await payee.setValue('Nouveau payeur');
    await payee.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    await draftRow.find('input[aria-label="Montant (€)"]').setValue('9,99');
    await pickCombobox(draftRow.find('input[aria-label="Enveloppe"]'), 'cour');
    await draftRow.find('button').trigger('click'); // Enregistrer
    await flushPromises();
    expect(vi.mocked(api.createTransaction).mock.calls[0]![0]).toMatchObject({ payee: 'Nouveau payeur' });
  });

  it('la combobox bénéficiaire suggère les bénéficiaires existants (dédup, tri fr)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({
      transactions: [
        { ...transactions[0]!, payee: 'carrefour' },
        { ...transactions[0]!, id: 't9', payee: '  Carrefour  ' },
        { ...transactions[0]!, id: 't10', payee: 'Épicerie' },
        { ...transactions[0]!, id: 't11', payee: '   ' },
        { ...transactions[0]!, id: 't12', payee: null },
      ],
    });
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.find('.add-transaction').trigger('click');
    await flushPromises();
    const payee = wrapper.find('tr.draft-row').find('input[aria-label="Bénéficiaire"]');
    await payee.trigger('focus');
    await flushPromises();
    const texts = Array.from(document.querySelectorAll('li[role="option"]')).map((li) => li.textContent?.trim());
    expect(texts).toEqual(['carrefour', 'Épicerie']);
  });
});

describe('RegisterView — suppression confirmée (AC-3.5)', () => {
  it('corbeille → modale → confirmation : deleteTransaction appelé', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const trash = wrapper.findAll('button.icon-btn')[0];
    await trash.trigger('click');
    await flushPromises();
    expect(wrapper.find('.modal h2').text()).toContain('Supprimer cette transaction ?');
    const confirm = wrapper.findAll('.modal-actions button').find((b) => b.text() === 'Supprimer');
    expect(confirm).toBeDefined();
    await (confirm as NonNullable<typeof confirm>).trigger('click');
    await flushPromises();
    expect(api.deleteTransaction).toHaveBeenCalledWith('t1');
    expect(wrapper.find('.modal').exists()).toBe(false);
  });

  it('Annuler laisse la transaction intacte', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.findAll('button.icon-btn')[0].trigger('click');
    await flushPromises();
    const cancel = wrapper.findAll('.modal-actions button').find((b) => b.text() === 'Annuler');
    await (cancel as NonNullable<typeof cancel>).trigger('click');
    await flushPromises();
    expect(api.deleteTransaction).not.toHaveBeenCalled();
  });
});

describe('RegisterView — brouillon de création (AC-3.1)', () => {
  it('crée une dépense avec enveloppe via la ligne brouillon', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.find('.add-transaction').trigger('click');
    await flushPromises();
    const draftRow = wrapper.find('tr.draft-row');
    expect(draftRow.exists()).toBe(true);
    await draftRow.find('input[aria-label="Montant (€)"]').setValue('12,34');
    await pickCombobox(draftRow.find('input[aria-label="Enveloppe"]'), 'cour');
    await draftRow.find('button').trigger('click'); // Enregistrer
    await flushPromises();
    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(api.createTransaction).mock.calls[0]![0];
    expect(payload).toMatchObject({ account_id: 'acc1', category_id: 'cat1', type: 'expense', amount_mins: 1234 });
    expect(wrapper.find('tr.draft-row').exists()).toBe(false);
  });

  it('une dépense sans enveloppe (compte du budget) est refusée côté client (AC-3.2)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.find('.add-transaction').trigger('click');
    await flushPromises();
    const draftRow = wrapper.find('tr.draft-row');
    await draftRow.find('input[aria-label="Montant (€)"]').setValue('5,00');
    await draftRow.find('button').trigger('click');
    await flushPromises();
    expect(api.createTransaction).not.toHaveBeenCalled();
    expect(wrapper.find('.alert.error').text()).toContain('enveloppe');
    expect(wrapper.find('tr.draft-row').exists()).toBe(true); // le brouillon reste ouvert
  });

  it('création d\'un transfert : destination obligatoire et différente (AC-4.1)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.find('.add-transaction').trigger('click');
    await flushPromises();
    const draftRow = wrapper.find('tr.draft-row');
    await draftRow.find('select[aria-label="Type"]').setValue('transfer');
    await flushPromises();
    await draftRow.find('input[aria-label="Montant (€)"]').setValue('10,00');
    await draftRow.find('button').trigger('click');
    await flushPromises();
    expect(api.createTransaction).not.toHaveBeenCalled(); // pas de destination → refus
    expect(wrapper.find('.alert.error').text()).toContain('destination');
    await pickCombobox(draftRow.find('input[aria-label="Compte destination"]'), 'é');
    await draftRow.find('button').trigger('click');
    await flushPromises();
    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createTransaction).mock.calls[0]![0]).toMatchObject({
      type: 'transfer',
      account_id: 'acc1',
      transfer_account_id: 'acc2',
      amount_mins: 1000,
    });
  });
});

describe('RegisterView — colonne réglée', () => {
  it('la bascule cleared appelle patchTransaction', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    const checkbox = wrapper.findAll('input[type="checkbox"]')[2]; // t3 non réglée
    await checkbox.trigger('change');
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t3', { cleared: true });
  });
});

describe('RegisterView — transferts visibles des deux comptes (B1)', () => {
  it('registre source : le transfert s\'affiche en DÉBIT (AC-B1.1)', async () => {
    const wrapper = mount(RegisterView); // acc1 = source du transfert t2
    await flushPromises();
    const row = wrapper
      .findAll('table.register tbody tr')
      .find((r) => r.text().includes('→ Épargne'));
    expect(row).toBeDefined();
    const cells = row!.findAll('td.num');
    expect(cells).toHaveLength(1); // colonne fusionnée « Montant » signée (SPEC C2)
    expect(cells[0]!.text()).toContain('-50,00 €'); // transfert = débit vu de la source
  });

  it('registre destination : le transfert s\'affiche en CRÉDIT, pied de page correct (AC-B1.1/B1.2)', async () => {
    routeParams.id = 'acc2';
    const wrapper = mount(RegisterView);
    await flushPromises();
    const rows = wrapper.findAll('table.register tbody tr');
    expect(rows).toHaveLength(2); // t4 (dépense acc2) + t2 (transfert entrant)
    const row = rows.find((r) => r.text().includes('← Courant'));
    expect(row).toBeDefined();
    const cells = row!.findAll('td.num');
    expect(cells).toHaveLength(1); // colonne fusionnée « Montant » signée (SPEC C2)
    expect(cells[0]!.text()).toContain('50,00 €');
    expect(cells[0]!.text()).not.toContain('-50,00'); // transfert = crédit vu de la destination
    // Pied de page : +5000 (transfert entrant réglé) − 500 (dépense réglée) = 4500,
    // aucune double lecture de la ligne unique de transfert.
    expect(wrapper.find('.footer-figures').text()).toContain('45,00 €');
  });
});
describe('RegisterView — enveloppe sur les transferts (SPEC-transfer-envelope)', () => {
  const transferWithCategory = (over: Partial<Transaction> = {}): Transaction => ({
    id: 't2', account_id: 'acc1', category_id: 'cat1', transfer_account_id: 'acc2',
    date: `${thisMonth}-01`, amount_mins: 5000, type: 'transfer', note: null, payee: null,
    cleared: true, created_at: '', updated_at: '',
    ...over,
  });

  /** Ouvre l'éditeur de la cellule Enveloppe d'une ligne et retourne la ligne. */
  async function openCategoryEditor(wrapper: ReturnType<typeof mount>, rowIndex = 0) {
    const row = wrapper.findAll('table.register tbody tr')[rowIndex]!;
    await row.findAll('td.editable')[2].trigger('click');
    await flushPromises();
    return row;
  }

  it('affichage : « → compte · enveloppe » registre source, « ← compte · enveloppe » destination (TE-3)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [transferWithCategory()] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.find('table.register tbody tr').text()).toContain('→ Épargne · Courses');

    routeParams.id = 'acc2'; // même ligne, vue du compte destination
    const wrapper2 = mount(RegisterView);
    await flushPromises();
    expect(wrapper2.find('table.register tbody tr').text()).toContain('← Courant · Courses');
  });

  it('affichage : transfert sans enveloppe inchangé (pas de séparateur)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [transferWithCategory({ category_id: null })] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    const text = wrapper.find('table.register tbody tr').text();
    expect(text).toContain('→ Épargne');
    expect(text).not.toContain('·');
  });

  it('édition : enveloppe ET destination proposées, enveloppe préremplie (TE-1)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [transferWithCategory()] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = await openCategoryEditor(wrapper);
    expect((row.find('select[aria-label="Type"]').element as HTMLSelectElement).value).toBe('transfer');
    const env = row.find('input[aria-label="Enveloppe"]');
    expect(env.exists()).toBe(true);
    expect((env.element as HTMLInputElement).value).toBe('Courses'); // préremplie depuis category_id
    const dest = row.find('input[aria-label="Compte destination"]');
    expect(dest.exists()).toBe(true);
    expect((dest.element as HTMLInputElement).value).toBe('Épargne');
  });

  it('édition : changer la destination préserve l\'enveloppe (TE-2)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [transferWithCategory()] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = await openCategoryEditor(wrapper);
    await pickCombobox(row.find('input[aria-label="Compte destination"]'), 'é');
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t2', {
      type: 'transfer',
      category_id: 'cat1', // JAMAIS null figé (régression TE-2)
      transfer_account_id: 'acc2',
    });
  });

  it('édition : assigner une enveloppe préserve la destination (TE-2)', async () => {
    vi.mocked(api.listCategories).mockResolvedValue({
      categories: [...categories, { id: 'cat2', group_id: 'grp1', name: 'But: Epargne', position: 1, deleted_at: null }],
    });
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [transferWithCategory({ category_id: null })] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = await openCategoryEditor(wrapper);
    await pickCombobox(row.find('input[aria-label="Enveloppe"]'), 'epargne');
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t2', {
      type: 'transfer',
      category_id: 'cat2',
      transfer_account_id: 'acc2', // destination conservée
    });
  });

  it('édition : retirer l\'enveloppe (« — enveloppe — */) repasse category_id à null (TE-2/TE-4)', async () => {
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions: [transferWithCategory()] });
    const wrapper = mount(RegisterView);
    await flushPromises();
    const row = await openCategoryEditor(wrapper);
    await pickEmptyEntry(row.find('input[aria-label="Enveloppe"]'));
    await flushPromises();
    expect(api.patchTransaction).toHaveBeenCalledWith('t2', {
      type: 'transfer',
      category_id: null,
      transfer_account_id: 'acc2',
    });
  });

  it('brouillon : création d\'un transfert avec enveloppe (non-régression TE-4)', async () => {
    const wrapper = mount(RegisterView);
    await flushPromises();
    await wrapper.find('.add-transaction').trigger('click');
    await flushPromises();
    const draftRow = wrapper.find('tr.draft-row');
    await draftRow.find('select[aria-label="Type"]').setValue('transfer');
    await flushPromises();
    await draftRow.find('input[aria-label="Montant (€)"]').setValue('80,00');
    await pickCombobox(draftRow.find('input[aria-label="Enveloppe"]'), 'cour');
    await pickCombobox(draftRow.find('input[aria-label="Compte destination"]'), 'é');
    await draftRow.find('button').trigger('click'); // Enregistrer
    await flushPromises();
    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.createTransaction).mock.calls[0]![0]).toMatchObject({
      type: 'transfer',
      account_id: 'acc1',
      category_id: 'cat1',
      transfer_account_id: 'acc2',
      amount_mins: 8000,
    });
  });
});
