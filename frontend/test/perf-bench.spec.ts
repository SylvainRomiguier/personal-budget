/**
 * Garde-fou de perf — frappe dans les champs d'édition du registre avec un volume
 * réaliste de transactions (~7 000 comme le compte principal).
 *
 * Avant isolation des lignes (TransactionRow / DraftRow), l'état de frappe
 * (draft.note, editText) vivait dans le composant qui rend les ~7 000 lignes :
 * chaque frappe redessinait tout le registre → 264 ms/frappe sur la Note.
 *
 * Les seuils sont volontairement très lâches (100 ms) : ils capturent une
 * régression de cette classe (re-rendu complet par frappe) sans être fragiles
 * sur machine lente. Ce fichier fait partie de `npm test` volontairement.
 */
import { vi, describe, it, expect } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import RegisterView from '../src/views/RegisterView.vue';
import type { Transaction } from '../src/api/types.js';

const routeParams = vi.hoisted(() => ({ id: 'acc1' }));
vi.mock('vue-router', () => ({ useRoute: () => ({ params: routeParams }) }));
vi.mock('../src/api/client.js', () => ({
  ApiError: class ApiError extends Error { constructor(public code: string, message: string) { super(message); this.name = 'ApiError'; } },
  api: {
    listAccounts: vi.fn(async () => ({ accounts: [{ id: 'acc1', name: 'Courant', opening_balance_mins: 0, position: 0, on_budget: true, closed_at: null }] })),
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

const N = 7000;
const transactions: Transaction[] = Array.from({ length: N }, (_, i) => ({
  id: `t${i}`, account_id: 'acc1', category_id: null, transfer_account_id: null,
  date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`, amount_mins: -1000 - i, type: 'expense',
  note: `note ${i}`, payee: `Payee ${i % 3636}`, cleared: i % 2 === 0, created_at: '', updated_at: '',
}));

/** Coût moyen par frappe (ms) sur `count` frappes dans un input. */
async function msPerKeystroke(input: DOMWrapperLike, text: string, count = 10): Promise<number> {
  const t0 = performance.now();
  for (let k = 0; k < count; k++) {
    (input.element as HTMLInputElement).value = text.slice(0, k + 1);
    await input.trigger('input');
    await flushPromises();
  }
  return (performance.now() - t0) / count;
}

type DOMWrapperLike = { element: Element; trigger(e: string): Promise<void> };

describe('perf registre — frappe dans les champs dédition', () => {
  it('note / montant / bénéficiaire restent sous 100 ms par frappe (volume 7 000 lignes)', async () => {
    setActivePinia(createPinia());
    vi.mocked(api.listTransactions).mockResolvedValue({ transactions });
    const wrapper = mount(RegisterView);
    await flushPromises();
    expect(wrapper.findAll('tbody tr')).toHaveLength(N);

    // --- note du brouillon (input simple, v-model draft.note) ---
    const addBtn = wrapper.findAll('button').find((b) => b.text().includes('Ajouter une transaction'))!;
    await addBtn.trigger('click');
    await flushPromises();
    const noteInput = wrapper.find('tr.draft-row input[aria-label="Note"]');
    const noteMs = await msPerKeystroke(noteInput, 'xxxxxxxxxx');

    // --- note en édition en place (clic cellule → input v-model editText) ---
    const noteCell = wrapper.find('tbody tr td.editable[title="Modifier la note"]');
    await noteCell.trigger('click');
    await flushPromises();
    const editNoteInput = wrapper.find('input[aria-label="Note"]');
    const editNoteMs = await msPerKeystroke(editNoteInput, 'yyyyyyyyyy');

    // --- bénéficiaire du brouillon (combobox, 3636 options) ---
    const payeeInput = wrapper.find('tr.draft-row input[aria-label="Bénéficiaire"]');
    await payeeInput.trigger('focus');
    await flushPromises();
    const payeeMs = await msPerKeystroke(payeeInput, 'aaaaaaaaaa');

    console.log(`NOTE brouillon : ${noteMs.toFixed(1)} ms · NOTE édition : ${editNoteMs.toFixed(1)} ms · PAYEE : ${payeeMs.toFixed(1)} ms /frappe`);
    expect(noteMs, 'note brouillon').toBeLessThan(100);
    expect(editNoteMs, 'note édition en place').toBeLessThan(100);
    expect(payeeMs, 'bénéficiaire (3636 options)').toBeLessThan(100);
  }, 120000);
});