<script setup lang="ts">
/**
 * Éditeur d'éclat — SPEC.md v2.0 §6.2. Rend des <tr> (fragment) : doit vivre dans
 * un <table>. Utilisé par DraftRow (saisie) et TransactionRow (affichage déplié en
 * lecture + édition en place). Le total bloquant (Σ == montant global) est vérifié
 * par le parent avant sauvegarde ; le pied affiche Σ et l'écart en clair.
 *
 * R2 : une sous-ligne porte soit un compte de transfert (transfert ⇒ figé sur la
 * parente), soit un bénéficiaire ; R6 : idem pour un parent de type transfert.
 */
import { computed } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { formatMins, parseAmountInput } from '../utils/money.js';
import FuzzyCombobox from './FuzzyCombobox.vue';
import IconAction from './IconAction.vue';
import type { SplitLineDraft } from '../utils/splits.js';
import type { ComboboxOption } from './FuzzyCombobox.vue';
import type { TransactionType } from '../api/types.js';

const props = defineProps<{
  type: TransactionType;
  parentAccountId: string;
  parentTransferAccountId: string;
  lines: SplitLineDraft[];
  payeeOptions: ComboboxOption[];
  envelopeOptions: ComboboxOption[];
  /** Saisie/édition : inputs + boutons ; false : lecture seule (registre déplié). */
  editable: boolean;
  hasBankRows: boolean;
  showCategory: boolean;
  showNote: boolean;
  /** Nombre de colonnes du registre (pied de ligne). */
  colspan: number;
  /** Grandeur positive du montant global (null si saisie invalide) — pour l'écart. */
  globalMins: number | null;
  /** Compte parent du budget + type dépense : chaque sous-ligne exige une enveloppe (R3).
   *  Une sous-ligne sans enveloppe porte le même signal d'avertissement que les lignes « à classer ». */
  requireEnvelopes: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:lines', lines: SplitLineDraft[]): void;
  (e: 'save'): void;
  (e: 'cancel'): void;
}>();

const store = useBudgetStore();

const isTransfer = computed(() => props.type === 'transfer');

function accountName(id: string | null): string {
  if (!id) return '';
  return store.allAccounts.find((a) => a.id === id)?.name ?? '(compte inconnu)';
}

function envelopeName(id: string): string {
  if (!id) return '—';
  return store.categories.find((c) => c.id === id)?.name ?? '(enveloppe inconnue)';
}

function lineMins(line: SplitLineDraft): number {
  const mins = parseAmountInput(line.amountText);
  return mins === null ? 0 : mins;
}

/** Affichage en lecture : montant signé selon la convention du registre (FR-02). */
function signedForDisplay(line: SplitLineDraft): number {
  const mins = lineMins(line);
  return props.type === 'expense' ? -mins : mins;
}

const sumMins = computed(() => props.lines.reduce((sum, line) => sum + lineMins(line), 0));

/** Sous-lignes sans enveloppe (R3, comptes du budget) : avertissement visible, même signal que le registre. */
const missingEnvelopeCount = computed(
  () => (props.requireEnvelopes ? props.lines.filter((line) => !line.categoryId).length : 0),
);

function setLine(index: number, patch: Partial<SplitLineDraft>): void {
  emit('update:lines', props.lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));
}

function addLine(): void {
  emit('update:lines', [
    ...props.lines,
    { payee: '', categoryId: '', transferAccountId: props.parentTransferAccountId, amountText: '' },
  ]);
}

function removeLine(index: number): void {
  emit('update:lines', props.lines.filter((_line, i) => i !== index));
}
</script>

<template>
  <tr v-for="(line, index) in lines" :key="index" class="split-row">
    <td v-if="hasBankRows" class="merge-col" />
    <td class="cleared-col" />
    <td class="date-col nowrap" />
    <td class="split-indent">
      <template v-if="isTransfer">
        <span class="cell-body">Transfer : {{ accountName(parentTransferAccountId) }}</span>
      </template>
      <FuzzyCombobox
        v-else-if="editable"
        label="Bénéficiaire"
        :options="payeeOptions"
        :model-value="line.payee"
        allow-free-entry
        @update:model-value="setLine(index, { payee: $event })"
      />
      <span v-else class="cell-body">{{ line.payee }}</span>
    </td>
    <td v-if="showCategory" class="split-indent">
      <span
        v-if="requireEnvelopes && !line.categoryId"
        class="badge-warn"
        title="À classer : une dépense d'un compte du budget exige une enveloppe par sous-ligne"
      ><IconAction name="warn" :size="12" /> à classer</span>
      <FuzzyCombobox
        v-if="editable"
        label="Enveloppe"
        empty-label="— enveloppe —"
        :options="envelopeOptions"
        :model-value="line.categoryId"
        @update:model-value="setLine(index, { categoryId: $event })"
      />
      <span v-else class="cell-body">{{ envelopeName(line.categoryId) }}</span>
    </td>
    <td v-if="showNote" />
    <td class="num">
      <input
        v-if="editable"
        type="text"
        class="num amount-input"
        inputmode="decimal"
        aria-label="Montant de la sous-ligne (€)"
        placeholder="0,00"
        :value="line.amountText"
        @input="setLine(index, { amountText: ($event.target as HTMLInputElement).value })"
      />
      <span v-else :class="{ negative: signedForDisplay(line) < 0 }">{{ formatMins(signedForDisplay(line)) }}</span>
    </td>
    <td class="actions-col">
      <button
        v-if="editable"
        type="button"
        class="icon-btn"
        :aria-label="`Supprimer la sous-ligne ${index + 1}`"
        title="Supprimer la sous-ligne"
        @click="removeLine(index)"
      >
        <IconAction name="trash" />
      </button>
    </td>
  </tr>
  <tr v-if="editable || missingEnvelopeCount > 0" class="split-footer">
    <td :colspan="colspan">
      <span v-if="missingEnvelopeCount > 0" class="warn-text" role="alert">
        <IconAction name="warn" :size="12" />
        {{ missingEnvelopeCount }} sous-ligne(s) sans enveloppe : une dépense d'un compte du budget exige une enveloppe par sous-ligne.
      </span>
      <span class="split-sum">
        Σ sous-lignes : {{ formatMins(sumMins) }}
        <template v-if="globalMins !== null"> — écart : {{ formatMins(sumMins - globalMins) }}</template>
      </span>
      <button v-if="editable" type="button" class="secondary" @click="addLine">+ Ajouter une sous-ligne</button>
      <button v-if="editable" type="button" @click="emit('save')">Enregistrer</button>
      <button v-if="editable" type="button" class="secondary" @click="emit('cancel')">Annuler</button>
    </td>
  </tr>
</template>