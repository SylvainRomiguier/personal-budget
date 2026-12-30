<script setup lang="ts">
/**
 * Ligne du registre (/compte/:id) — composant de ligne isolé (perf frappe).
 *
 * L'état d'édition (cellule éditée, texte, type/enveloppe/destination) est
 * PROPRIÉTAIRE de la ligne : une frappe ne redessine que cette ligne, pas les
 * ~7 000 autres du registre (le composant parent ne re-rend plus par frappe).
 */
import { computed, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { formatMins, parseAmountInput } from '../utils/money.js';
import FuzzyCombobox from './FuzzyCombobox.vue';
import IconAction from './IconAction.vue';
import SplitEditor from './SplitEditor.vue';
import type { SplitLineDraft } from '../utils/splits.js';
import type { ComboboxOption } from './FuzzyCombobox.vue';
import type { Transaction, TransactionType } from '../api/types.js';

type EditField = 'date' | 'payee' | 'note' | 'amount' | 'category' | 'split';

const props = defineProps<{
  t: Transaction;
  accountId: string;
  showCategory: boolean;
  showNote: boolean;
  hasBankRows: boolean;
  merged: boolean;
  /** Le compte courant est-il dans le budget (valide l'exigence d'enveloppe) ? */
  onBudget: boolean;
  payeeOptions: ComboboxOption[];
  envelopeOptions: ComboboxOption[];
  accountOptions: ComboboxOption[];
}>();

const emit = defineEmits<{
  (e: 'delete', t: Transaction): void;
  (e: 'toggle-merge', id: string): void;
}>();

const store = useBudgetStore();

// --- édition en place cellule par cellule (AC-3.3) — état local à la ligne ---
const editingField = ref<EditField | null>(null);
const editText = ref('');
const editType = ref<TransactionType>('expense');
const editCategory = ref('');
const editTransfer = ref('');

// --- éclat (« Split (multiple categories)… », SPEC.md v2.0 §6.2) ---
/** Sous-lignes dépliées en lecture sous la ligne parente. */
const expanded = ref(false);
/** Sous-lignes en cours d'édition en place. */
const splitLines = ref<SplitLineDraft[]>([]);
const hasSplits = computed(() => (props.t.splits?.length ?? 0) > 0);
const splitEditing = computed(() => editingField.value === 'split');
/** Nombre de colonnes du registre (pied de ligne SplitEditor). */
const colspan = computed(() => 5 + (props.hasBankRows ? 1 : 0) + (props.showCategory ? 1 : 0) + (props.showNote ? 1 : 0));

function isEditing(field: EditField): boolean {
  return editingField.value === field;
}

/** Préremplit un éditeur de montant avec une chaîne analysable par parseAmountInput ("12,34"). */
function amountToInput(mins: number): string {
  const abs = Math.abs(mins);
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  return cents === 0 ? String(whole) : `${whole},${String(cents).padStart(2, '0')}`;
}

function startSplitEdit(): void {
  splitLines.value = (props.t.splits ?? []).map((line) => ({
    payee: line.payee ?? '',
    categoryId: line.category_id ?? '',
    transferAccountId: line.transfer_account_id ?? '',
    amountText: amountToInput(line.amount_mins),
  }));
  editingField.value = 'split';
}

function startEdit(field: EditField): void {
  editingField.value = field;
  editText.value = '';
  if (field === 'date') editText.value = props.t.date;
  else if (field === 'payee') editText.value = props.t.payee ?? '';
  else if (field === 'note') editText.value = props.t.note ?? '';
  else if (field === 'amount') editText.value = amountToInput(props.t.amount_mins);
  else {
    editType.value = props.t.type;
    editCategory.value = props.t.category_id ?? '';
    editTransfer.value = props.t.transfer_account_id ?? '';
  }
}

function cancelEdit(): void {
  editingField.value = null;
}

function setError(e: unknown): void {
  store.error = e instanceof Error ? e.message : String(e);
}

async function commitText(field: 'date' | 'payee' | 'note'): Promise<void> {
  if (editingField.value === null) return;
  const id = props.t.id;
  editingField.value = null;
  const patch: Record<string, unknown> =
    field === 'date'
      ? { date: editText.value }
      : field === 'payee'
        ? { payee: editText.value.trim() || null }
        : { note: editText.value.trim() || null };
  try {
    await store.updateTransaction(id, patch);
  } catch (e) {
    setError(e);
  }
}

async function commitAmount(): Promise<void> {
  if (editingField.value === null) return;
  const mins = parseAmountInput(editText.value);
  if (mins === null || mins <= 0) {
    store.error = 'Saisissez un montant valide (ex. 12,34).'; // AC-3.2 : l'éditeur reste ouvert
    return;
  }
  const id = props.t.id;
  editingField.value = null;
  try {
    await store.updateTransaction(id, { amount_mins: mins }); // grandeur positive ; le backend applique le signe (A3)
  } catch (e) {
    setError(e);
  }
}

// AC-3.4 : le sélecteur de type vit dans l'éditeur de la cellule « Enveloppe » ;
// le changement de type ne valide qu'avec le champ contextuel (patch atomique).
function onEditTypeChange(t: TransactionType): void {
  editType.value = t;
  editCategory.value = '';
  editTransfer.value = '';
}

async function commitCategory(): Promise<void> {
  if (editingField.value === null) return;
  const type = editType.value;
  if (type === 'expense' && !editCategory.value && props.onBudget) {
    store.error = 'Une dépense d\'un compte du budget exige une enveloppe.';
    return;
  }
  if (type === 'transfer') {
    if (!editTransfer.value) {
      store.error = 'Un transfert nécessite un compte destination.';
      return;
    }
    if (editTransfer.value === props.accountId) {
      store.error = 'Le compte destination doit être différent du compte source.';
      return;
    }
  }
  const id = props.t.id;
  editingField.value = null;
  // Dépense et revenu partagent la même forme : category_id (optionnel pour le revenu,
  // FR-11 ; exigé pour la dépense d'un compte du budget, vérifié ci-dessus) ; le transfert
  // porte un compte destination.
  // Tous les types portent category_id (optionnel pour le revenu FR-11 et le transfert —
  // SPEC-transfer-envelope TE-2 : le patch ne fige jamais l'enveloppe à null ; changer la
  // destination préserve l'enveloppe et vice versa) ; exigé pour la dépense d'un compte du
  // budget (vérifié ci-dessus) ; le transfert ajoute sa destination.
  const patch: Record<string, unknown> = {
    type,
    category_id: editCategory.value || null,
    transfer_account_id: type === 'transfer' ? editTransfer.value : null,
  };
  try {
    await store.updateTransaction(id, patch);
  } catch (e) {
    setError(e);
  }
}

async function toggleCleared(): Promise<void> {
  try {
    await store.updateTransaction(props.t.id, { cleared: !props.t.cleared });
  } catch (e) {
    setError(e);
  }
}

// B1 : montant affiché selon la perspective du compte courant — un transfert est un
// DÉBIT vu de la source, un CRÉDIT vu de la destination (magnitude stockée positive).
function viewAmount(): number {
  const t = props.t;
  if (t.type === 'transfer') {
    return t.account_id === props.accountId ? -t.amount_mins : t.amount_mins;
  }
  return t.amount_mins;
}

/** Compte correspondant à un transfert, du point de vue du compte courant. */
function counterpartyId(): string | null {
  const t = props.t;
  return t.account_id === props.accountId ? t.transfer_account_id : t.account_id;
}

function categoryName(): string {
  const id = props.t.category_id;
  if (!id) return '';
  return store.categories.find((c) => c.id === id)?.name ?? '';
}

function accountName(id: string | null): string {
  if (!id) return '';
  return store.allAccounts.find((a) => a.id === id)?.name ?? '(compte inconnu)';
}

/**
 * Libellé d'une ligne transfert (SPEC-transfer-envelope TE-3) : compte correspondant
 * + enveloppe assignée si présente (« → Livret A · But: Epargne »), dans les deux
 * registres (la même ligne est vue de la source comme de la destination).
 */
function transferLabel(): string {
  const arrow = props.t.account_id === props.accountId ? '→' : '←';
  const cat = categoryName();
  const base = `${arrow} ${accountName(counterpartyId())}`;
  return cat ? `${base} · ${cat}` : base;
}

/**
 * Ligne à classer : dépense d'un compte DU BUDGET sans enveloppe — signal d'avertissement
 * identique pour source « bank » et « manual » (un éclat porte ses enveloppes par sous-ligne).
 */
function needsCategory(): boolean {
  const t = props.t;
  return props.onBudget && t.type === 'expense' && !t.category_id && !hasSplits.value;
}

/** Sous-lignes en lecture (affichage déplié) : montants signés → texte. */
const readableLines = computed<SplitLineDraft[]>(() =>
  (props.t.splits ?? []).map((line) => ({
    payee: line.payee ?? '',
    categoryId: line.category_id ?? '',
    transferAccountId: line.transfer_account_id ?? '',
    amountText: String(Math.abs(line.amount_mins)),
  })),
);

async function commitSplit(): Promise<void> {
  if (!splitEditing.value) return;
  const t = props.t;
  const sum = splitLines.value.reduce((acc, line) => acc + (parseAmountInput(line.amountText) ?? 0), 0);
  if (sum !== Math.abs(t.amount_mins)) {
    store.error = `La somme des sous-lignes (${formatMins(sum)}) ne correspond pas au montant global (${formatMins(Math.abs(t.amount_mins))}).`; // R1
    return;
  }
  if (t.type === 'expense' && props.onBudget && splitLines.value.some((line) => !line.categoryId)) {
    store.error = 'Chaque sous-ligne d\'une dépense d\'un compte du budget exige une enveloppe.'; // R3
    return;
  }
  const splits = splitLines.value.map((line) => ({
    category_id: line.categoryId || null,
    // R2/R6 : une sous-ligne de transfert porte le compte de la parente, pas de bénéficiaire.
    transfer_account_id: t.type === 'transfer' ? t.transfer_account_id : null,
    payee: t.type === 'transfer' ? null : line.payee.trim() || null,
    amount_mins: parseAmountInput(line.amountText) ?? 0,
  }));
  editingField.value = null;
  expanded.value = true;
  try {
    await store.updateTransaction(t.id, { splits });
  } catch (e) {
    setError(e);
  }
}
</script>

<template>
  <tr :class="{ uncleared: !t.cleared, 'needs-category': needsCategory() }">
    <td v-if="hasBankRows" class="merge-col">
      <input type="checkbox" :checked="merged" :aria-label="`Sélectionner la transaction ${t.date} pour la fusionner`" @change="emit('toggle-merge', t.id)" />
    </td>
    <td class="cleared-col">
      <input
        type="checkbox"
        :checked="t.cleared"
        :aria-label="`Marquer ${t.date} ${t.payee ?? ''} comme réglée`"
        @change="toggleCleared"
      />
      <!-- SPEC.md v3.0 : « cadenas » indicatif posé par la réconciliation (ne bloque rien). -->
      <span v-if="t.reconciled" title="Réconciliée" class="reconciled-lock"><IconAction name="lock" :size="12" /></span>
    </td>
    <!-- AC-3.3 : édition en place cellule par cellule -->
    <td v-if="isEditing('date')" class="date-col nowrap">
      <input type="date" aria-label="Date" v-model="editText" @change="commitText('date')" @keydown.esc="cancelEdit" />
    </td>
    <td v-else class="date-col nowrap editable" title="Modifier la date" @click="startEdit('date')">{{ t.date }}</td>

    <td v-if="isEditing('payee')">
      <FuzzyCombobox
        label="Bénéficiaire"
        :options="payeeOptions"
        :model-value="editText"
        allow-free-entry
        @update:model-value="editText = $event"
        @change="commitText('payee')"
        @keydown.esc="cancelEdit"
      />
    </td>
    <td v-else class="editable" title="Modifier le bénéficiaire" @click="startEdit('payee')">{{ t.payee ?? '' }}</td>

    <td
      v-if="showCategory"
      :class="{ 'cell-editor': isEditing('category'), editable: !isEditing('category') && !hasSplits }"
      :title="isEditing('category') ? undefined : (hasSplits ? 'Déplier / replier les sous-lignes' : 'Modifier le type / l\'enveloppe')"
      @click="hasSplits ? (expanded = !expanded) : (!isEditing('category') && startEdit('category'))"
    >
      <template v-if="isEditing('category')">
        <select aria-label="Type" :value="editType" @change="onEditTypeChange(($event.target as HTMLSelectElement).value as TransactionType)">
          <option value="expense">Dépense</option>
          <option value="income">Revenu</option>
          <option value="transfer">Transfert</option>
        </select>
        <!-- Tous les types portent une enveloppe (optionnelle pour le revenu FR-11 et le
             transfert — SPEC-transfer-envelope TE-1/TE-4) ; le transfert ajoute une destination.
             SPEC F3 : combobox fuzzy live ; la sélection émet change → commitCategory immédiat
             (patch atomique enveloppe + destination, TE-2). -->
        <FuzzyCombobox
          label="Enveloppe"
          empty-label="— enveloppe —"
          :options="envelopeOptions"
          :model-value="editCategory"
          @update:model-value="editCategory = $event"
          @change="commitCategory"
        />
        <FuzzyCombobox
          v-if="editType === 'transfer'"
          label="Compte destination"
          empty-label="— destination —"
          :options="accountOptions"
          :model-value="editTransfer"
          @update:model-value="editTransfer = $event"
          @change="commitCategory"
        />
      </template>
      <template v-else>
        <span
          :class="{ 'transfer-cell': t.type === 'transfer' }"
          class="cell-body"
          :title="t.type === 'transfer' && !hasSplits ? transferLabel() : undefined"
        >
          <template v-if="hasSplits">
            Split (multiple categories)… ({{ t.splits?.length }})
            <button type="button" class="linklike" :aria-label="expanded ? 'Replier les sous-lignes' : 'Déplier les sous-lignes'" @click.stop="expanded = !expanded">{{ expanded ? '▾' : '▸' }}</button>
          </template>
          <template v-else-if="t.type === 'transfer'">
            {{ transferLabel() }}
          </template>
          <template v-else-if="t.type === 'income'">{{ categoryName() || '—' }}</template>
          <template v-else>
            <span v-if="needsCategory()" class="badge-warn" title="À classer : une dépense d'un compte du budget exige une enveloppe"><IconAction name="warn" :size="12" /> à classer</span>
            {{ categoryName() }}
          </template>
        </span>
      </template>
    </td>

    <td v-if="showNote" :class="{ editable: !isEditing('note') }" :title="isEditing('note') ? undefined : 'Modifier la note'" @click="!isEditing('note') && startEdit('note')">
      <template v-if="isEditing('note')">
        <input type="text" aria-label="Note" v-model="editText" @keydown.enter="commitText('note')" @blur="commitText('note')" @keydown.esc="cancelEdit" />
      </template>
      <template v-else>
        <span class="cell-body">{{ t.note ?? '' }}</span>
      </template>
    </td>

    <!-- SPEC C2 AC2.2 : colonne « Montant » fusionnée, signée -->
    <td v-if="isEditing('amount')" class="num">
      <input type="text" class="num amount-input" inputmode="decimal" aria-label="Montant (€)" v-model="editText" @keydown.enter="commitAmount" @blur="commitAmount" @keydown.esc="cancelEdit" />
    </td>
    <td v-else class="num editable" title="Modifier le montant" @click="startEdit('amount')">
      <span :class="{ negative: viewAmount() < 0 }">{{ formatMins(viewAmount()) }}</span>
    </td>

    <td class="actions-col">
      <button v-if="hasSplits" type="button" class="icon-btn" aria-label="Modifier l'éclat" title="Modifier l'éclat (sous-lignes)" @click="startSplitEdit">
        <IconAction name="edit" />
      </button>
      <button type="button" class="icon-btn" :aria-label="`Supprimer la transaction ${t.date}`" title="Supprimer la transaction" @click="emit('delete', t)">
        <IconAction name="trash" />
      </button>
    </td>
  </tr>
  <!-- Éclat déplié en lecture (SPEC.md v2.0 §6.2) : sous-lignes indentées. -->
  <SplitEditor
    v-if="expanded && !splitEditing"
    :type="t.type"
    :parent-account-id="accountId"
    :parent-transfer-account-id="t.transfer_account_id ?? ''"
    :lines="readableLines"
    :payee-options="payeeOptions"
    :envelope-options="envelopeOptions"
    :require-envelopes="props.onBudget && t.type === 'expense'"
    :editable="false"
    :has-bank-rows="hasBankRows"
    :show-category="showCategory"
    :show-note="showNote"
    :colspan="colspan"
    :global-mins="Math.abs(t.amount_mins)"
  />
  <!-- Édition en place d'un éclat : mêmes sous-lignes, en inputs. -->
  <SplitEditor
    v-if="splitEditing"
    :type="t.type"
    :parent-account-id="accountId"
    :parent-transfer-account-id="t.transfer_account_id ?? ''"
    :lines="splitLines"
    :payee-options="payeeOptions"
    :envelope-options="envelopeOptions"
    :require-envelopes="props.onBudget && t.type === 'expense'"
    editable
    :has-bank-rows="hasBankRows"
    :show-category="showCategory"
    :show-note="showNote"
    :colspan="colspan"
    :global-mins="Math.abs(t.amount_mins)"
    @update:lines="splitLines = $event"
    @save="commitSplit"
    @cancel="editingField = null"
  />
</template>