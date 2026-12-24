<script lang="ts">
/** Ligne brouillon « + Ajouter une transaction » (AC-3.1) — forme du brouillon. */
export interface Draft {
  type: 'expense' | 'income' | 'transfer';
  date: string;
  amountText: string;
  categoryId: string;
  transferAccountId: string;
  payee: string;
  note: string;
}
</script>

<script setup lang="ts">
/**
 * Ligne brouillon du registre — composant isolé (perf frappe).
 *
 * Le brouillon est MUTÉ en place (v-model sur ses propriétés) : chaque frappe ne
 * redessine que cette ligne, pas les milliers de lignes du registre. La validation
 * et la persistance (store.addTransaction) vivent ici ; le parent ne fait que
 * monter/démonter la ligne (v-if) et fermer le brouillon après sauvegarde.
 */
import { useBudgetStore } from '../stores/budget.js';
import { parseAmountInput } from '../utils/money.js';
import FuzzyCombobox from './FuzzyCombobox.vue';
import type { ComboboxOption } from './FuzzyCombobox.vue';
import type { TransactionType } from '../api/types.js';

const props = defineProps<{
  draft: Draft;
  accountId: string;
  /** Le compte courant est-il dans le budget (valide l'exigence d'enveloppe) ? */
  onBudget: boolean;
  showCategory: boolean;
  showNote: boolean;
  /** Des lignes d'origine bancaire sont-elles présentes (colonne de fusion) ? */
  hasBankRows: boolean;
  payeeOptions: ComboboxOption[];
  envelopeOptions: ComboboxOption[];
  accountOptions: ComboboxOption[];
}>();

const emit = defineEmits<{
  (e: 'saved'): void;
  (e: 'cancel'): void;
}>();

const store = useBudgetStore();

function onDraftTypeChange(t: TransactionType): void {
  props.draft.type = t;
  props.draft.categoryId = '';
  props.draft.transferAccountId = '';
}

async function saveDraft(): Promise<void> {
  const d = props.draft;
  const mins = parseAmountInput(d.amountText);
  if (mins === null || mins <= 0) {
    store.error = 'Saisissez un montant valide (ex. 12,34).';
    return;
  }
  if (d.type === 'expense' && !d.categoryId && props.onBudget) {
    store.error = 'Une dépense d\'un compte du budget exige une enveloppe.';
    return;
  }
  if (d.type === 'transfer') {
    if (!d.transferAccountId) {
      store.error = 'Un transfert nécessite un compte destination.';
      return;
    }
    if (d.transferAccountId === props.accountId) {
      store.error = 'Le compte destination doit être différent du compte source.';
      return;
    }
  }
  try {
    await store.addTransaction({
      account_id: props.accountId,
      category_id: d.type === 'transfer' ? null : d.categoryId || null,
      transfer_account_id: d.type === 'transfer' ? d.transferAccountId : null,
      date: d.date,
      amount_mins: mins, // grandeur positive ; le backend applique la convention de signe (A3)
      type: d.type,
      note: d.note || null,
      payee: d.payee || null,
    });
    emit('saved');
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}
</script>

<template>
  <tr class="draft-row">
    <td v-if="hasBankRows" class="merge-col" />
    <td class="cleared-col" />
    <td class="date-col nowrap">
      <input type="date" aria-label="Date" v-model="draft.date" />
    </td>
    <td>
      <FuzzyCombobox
        label="Bénéficiaire"
        :options="payeeOptions"
        :model-value="draft.payee"
        allow-free-entry
        @update:model-value="draft.payee = $event"
      />
    </td>
    <td v-if="showCategory" class="cell-editor">
      <select aria-label="Type" :value="draft.type" @change="onDraftTypeChange(($event.target as HTMLSelectElement).value as TransactionType)">
        <option value="expense">Dépense</option>
        <option value="income">Revenu</option>
        <option value="transfer">Transfert</option>
      </select>
      <!-- Dépense ET revenu portent une enveloppe (FR-11 : optionnelle pour le revenu,
           exigée pour la dépense d'un compte du budget) ; le transfert porte une destination.
           SPEC F3 : combobox fuzzy live (sous-séquence) plutôt que <select> natif. -->
      <FuzzyCombobox
        v-if="draft.type !== 'transfer'"
        label="Enveloppe"
        empty-label="— enveloppe —"
        :options="envelopeOptions"
        :model-value="draft.categoryId"
        @update:model-value="draft.categoryId = $event"
      />
      <FuzzyCombobox
        v-else
        label="Compte destination"
        empty-label="— destination —"
        :options="accountOptions"
        :model-value="draft.transferAccountId"
        @update:model-value="draft.transferAccountId = $event"
      />
    </td>
    <td v-if="showNote">
      <input type="text" aria-label="Note" placeholder="Note" v-model="draft.note" />
    </td>
    <td class="num">
      <input type="text" class="num amount-input" inputmode="decimal" aria-label="Montant (€)" placeholder="0,00" v-model="draft.amountText" @keydown.enter="saveDraft" />
    </td>
    <td class="actions-col">
      <button type="button" @click="saveDraft">Enregistrer</button>
      <button type="button" class="secondary" @click="emit('cancel')">Annuler</button>
    </td>
  </tr>
</template>