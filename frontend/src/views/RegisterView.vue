<script setup lang="ts">
/**
 * Registre (/compte/:id) — SPEC.md UX : grille pleine largeur (canvas), colonne « Montant »
 * fusionnée signée, en-tête sticky + colonnes R/Date figées (C2), contrôles de colonnes
 * (visibilité, densité, redimensionnement persistés — C3), barre d'outils recherche + dates,
 * édition en place cellule par cellule, ligne brouillon, suppression confirmée, réconciliation.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useBudgetStore } from '../stores/budget.js';
import { accountBalanceMins } from '../utils/balance.js';
import { formatMins, parseAmountInput } from '../utils/money.js';
import { currentDateKey, currentMonthKey, shiftMonth } from '../utils/dates.js';
import { normalize } from '../utils/fuzzy.js';
import IconAction from '../components/IconAction.vue';
import AppModal from '../components/AppModal.vue';
import AppAlerts from '../components/AppAlerts.vue';
import FuzzyCombobox from '../components/FuzzyCombobox.vue';
import type { Transaction, TransactionType } from '../api/types.js';

type EditField = 'date' | 'payee' | 'note' | 'amount' | 'category';
type ResizableCol = 'payee' | 'category' | 'note' | 'amount';
type DatePreset = 'all' | 'this' | 'last' | 'year';

const route = useRoute();
const store = useBudgetStore();

const accountId = computed(() => String(route.params.id ?? ''));
const account = computed(() => store.allAccounts.find((a) => a.id === accountId.value));
const workingBalance = computed(() => (account.value ? accountBalanceMins(account.value, store.transactions) : 0));

// --- barre d'outils : recherche + filtre de dates (AC-2, client-side) ---
const search = ref('');
const datePreset = ref<DatePreset>('all');

// --- SPEC C3 : contrôles de colonnes persistés (localStorage, clés préfixées pb.) ---
const colWidths = ref<Partial<Record<ResizableCol, number>>>({});
const visibleCols = ref({ category: true, note: true });
const denseMode = ref(false);
const colsOpen = ref(false);

const WIDTH_KEY = (id: string): string => `pb.register.cols.${id}`;
const VIS_KEY = 'pb.register.cols.visible';
const DENSITY_KEY = 'pb.register.density';

function loadPrefs(): void {
  try {
    colWidths.value = JSON.parse(localStorage.getItem(WIDTH_KEY(accountId.value)) ?? '{}') as Partial<Record<ResizableCol, number>>;
  } catch {
    colWidths.value = {};
  }
  try {
    const v = JSON.parse(localStorage.getItem(VIS_KEY) ?? 'null') as { category?: boolean; note?: boolean } | null;
    if (v && typeof v === 'object') visibleCols.value = { category: v.category !== false, note: v.note !== false };
  } catch {
    /* conserve les défauts */
  }
  try {
    denseMode.value = localStorage.getItem(DENSITY_KEY) === '1';
  } catch {
    /* conserve le défaut */
  }
}

// AC-2.4 : les filtres se réinitialisent au changement de compte ; les préférences de colonnes
// sont rechargées pour le compte visité.
watch(accountId, () => {
  search.value = '';
  datePreset.value = 'all';
  draft.value = null;
  editing.value = null;
  loadPrefs();
});

watch(colWidths, (v) => {
  try {
    localStorage.setItem(WIDTH_KEY(accountId.value), JSON.stringify(v));
  } catch {
    /* stockage indisponible */
  }
}, { deep: true });
watch(visibleCols, (v) => {
  try {
    localStorage.setItem(VIS_KEY, JSON.stringify(v));
  } catch {
    /* stockage indisponible */
  }
}, { deep: true });
watch(denseMode, (v) => {
  try {
    localStorage.setItem(DENSITY_KEY, v ? '1' : '0');
  } catch {
    /* stockage indisponible */
  }
});

const hasCustomWidths = computed(() => Object.keys(colWidths.value).length > 0);

function widthStyle(col: ResizableCol): Record<string, string> | undefined {
  const w = colWidths.value[col];
  return w ? { width: `${w}px` } : undefined;
}

/** SPEC C3 AC3.1 : poignée de redimensionnement (drag = largeur, double-clic = reset de la colonne). */
function startResize(col: ResizableCol, e: MouseEvent): void {
  e.preventDefault();
  const th = (e.target as HTMLElement).closest('th');
  const startW = th?.getBoundingClientRect().width ?? 120;
  const startX = e.clientX;
  const move = (ev: MouseEvent): void => {
    colWidths.value = { ...colWidths.value, [col]: Math.max(60, Math.round(startW + ev.clientX - startX)) };
  };
  const up = (): void => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

function resetCol(col: ResizableCol): void {
  const rest: Partial<Record<ResizableCol, number>> = { ...colWidths.value };
  delete rest[col];
  colWidths.value = rest;
}

function resetWidths(): void {
  colWidths.value = {};
}

// B1 (PR #6) : un transfert est une ligne unique ; il appartient aux DEUX registres —
// on l'inclut quand le compte courant en est l'une ou l'autre des parties.
const accountRows = computed(() =>
  store.transactions
    .filter(
      (t) =>
        t.account_id === accountId.value ||
        (t.type === 'transfer' && t.transfer_account_id === accountId.value),
    )
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
);

// B1 : montant affiché selon la perspective du compte courant — un transfert est un
// DÉBIT vu de la source, un CRÉDIT vu de la destination (magnitude stockée positive).
function viewAmount(t: Transaction): number {
  if (t.type === 'transfer') {
    return t.account_id === accountId.value ? -t.amount_mins : t.amount_mins;
  }
  return t.amount_mins;
}

/** Compte correspondant à un transfert, du point de vue du compte courant. */
function counterpartyId(t: Transaction): string | null {
  return t.account_id === accountId.value ? t.transfer_account_id : t.account_id;
}

function inDatePreset(date: string): boolean {
  switch (datePreset.value) {
    case 'all':
      return true;
    case 'this':
      return date.startsWith(currentMonthKey());
    case 'last':
      return date.startsWith(shiftMonth(currentMonthKey(), -1));
    case 'year':
      return date.startsWith(currentMonthKey().slice(0, 4));
  }
}

const rows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return accountRows.value.filter(
    (t) =>
      inDatePreset(t.date) &&
      (q === '' || (t.payee ?? '').toLowerCase().includes(q) || (t.note ?? '').toLowerCase().includes(q)),
  );
});

// --- pied de page : toujours sur TOUTES les transactions du compte (AC-2.3) ---
function contribution(t: Transaction): number {
  if (t.type === 'transfer') {
    if (t.account_id === accountId.value) return -t.amount_mins;
    if (t.transfer_account_id === accountId.value) return t.amount_mins;
    return 0;
  }
  return t.account_id === accountId.value ? t.amount_mins : 0;
}

const clearedSum = computed(() => accountRows.value.reduce((s, t) => s + (t.cleared ? contribution(t) : 0), 0));
const unclearedSum = computed(() => accountRows.value.reduce((s, t) => s + (t.cleared ? 0 : contribution(t)), 0));
const opening = computed(() => account.value?.opening_balance_mins ?? 0);
const clearedBalance = computed(() => opening.value + clearedSum.value);

function categoryName(id: string | null): string {
  if (!id) return '';
  return store.categories.find((c) => c.id === id)?.name ?? '';
}

function accountName(id: string | null): string {
  if (!id) return '';
  return store.allAccounts.find((a) => a.id === id)?.name ?? '(compte inconnu)';
}

// --- SPEC F3 : options des combobox fuzzy « Enveloppe » / « Compte destination » ---
// Enveloppe : catégories actives, groupées dans l'ordre des groupes du store
// (miroir des anciens <optgroup> ; groupLabel = nom du groupe).
const envelopeOptions = computed(() =>
  store.groups.flatMap((g) =>
    store.categories
      .filter((c) => c.group_id === g.id && c.deleted_at === null)
      .map((c) => ({ id: c.id, label: c.name, groupLabel: g.name })),
  ),
);

// Bénéficiaires connus (payee-fuzzy) : distincts, non vides, dédupliqués en
// insensible casse/accents (première écriture conservée), triés 'fr'. L'id est le
// libellé : en saisie libre la valeur validée est le texte tapé (ou l'id d'une
// option existante, aligné par FuzzyCombobox) — pas d'identifiant persistant.
const payeeOptions = computed(() => {
  const byKey = new Map<string, string>();
  for (const t of store.transactions) {
    const payee = t.payee?.trim();
    if (!payee) continue;
    const key = normalize(payee);
    if (!byKey.has(key)) byKey.set(key, payee);
  }
  return [...byKey.values()]
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .map((payee) => ({ id: payee, label: payee }));
});

// Compte destination (transferts) : comptes ouverts hors compte courant.
const accountOptions = computed(() =>
  store.openAccounts.filter((x) => x.id !== accountId.value).map((a) => ({ id: a.id, label: a.name })),
);

// --- édition en place cellule par cellule (AC-3.3) ---
const editing = ref<{ id: string; field: EditField } | null>(null);
const editText = ref('');
const editType = ref<TransactionType>('expense');
const editCategory = ref('');
const editTransfer = ref('');

function isEditing(t: Transaction, field: EditField): boolean {
  return editing.value !== null && editing.value.id === t.id && editing.value.field === field;
}

/** Préremplit un éditeur de montant avec une chaîne analysable par parseAmountInput ("12,34"). */
function amountToInput(mins: number): string {
  const abs = Math.abs(mins);
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  return cents === 0 ? String(whole) : `${whole},${String(cents).padStart(2, '0')}`;
}

/** Clic sur une cellule non éditée : ouvre l'éditeur ; clic pendant l'édition : ignoré. */
function onCategoryCellClick(t: Transaction): void {
  if (!isEditing(t, 'category')) startEdit(t, 'category');
}

function onNoteCellClick(t: Transaction): void {
  if (!isEditing(t, 'note')) startEdit(t, 'note');
}

function startEdit(t: Transaction, field: EditField): void {
  editing.value = { id: t.id, field };
  editText.value = '';
  if (field === 'date') editText.value = t.date;
  else if (field === 'payee') editText.value = t.payee ?? '';
  else if (field === 'note') editText.value = t.note ?? '';
  else if (field === 'amount') editText.value = amountToInput(t.amount_mins);
  else {
    editType.value = t.type;
    editCategory.value = t.category_id ?? '';
    editTransfer.value = t.transfer_account_id ?? '';
  }
}

function cancelEdit(): void {
  editing.value = null;
}

function setError(e: unknown): void {
  store.error = e instanceof Error ? e.message : String(e);
}

async function commitText(field: 'date' | 'payee' | 'note'): Promise<void> {
  if (editing.value === null) return;
  const { id } = editing.value;
  editing.value = null;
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
  if (editing.value === null) return;
  const mins = parseAmountInput(editText.value);
  if (mins === null || mins <= 0) {
    store.error = 'Saisissez un montant valide (ex. 12,34).'; // AC-3.2 : l'éditeur reste ouvert
    return;
  }
  const { id } = editing.value;
  editing.value = null;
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
  if (editing.value === null) return;
  const type = editType.value;
  if (type === 'expense' && !editCategory.value && account.value?.on_budget) {
    store.error = 'Une dépense d\'un compte du budget exige une enveloppe.';
    return;
  }
  if (type === 'transfer') {
    if (!editTransfer.value) {
      store.error = 'Un transfert nécessite un compte destination.';
      return;
    }
    if (editTransfer.value === accountId.value) {
      store.error = 'Le compte destination doit être différent du compte source.';
      return;
    }
  }
  const { id } = editing.value;
  editing.value = null;
  // Dépense et revenu partagent la même forme : category_id (optionnel pour le revenu,
  // FR-11 ; exigé pour la dépense d'un compte du budget, vérifié ci-dessus) ; le transfert
  // porte un compte destination.
  const patch: Record<string, unknown> =
    type === 'transfer'
      ? { type, category_id: null, transfer_account_id: editTransfer.value }
      : { type, category_id: editCategory.value || null, transfer_account_id: null };
  try {
    await store.updateTransaction(id, patch);
  } catch (e) {
    setError(e);
  }
}

// --- ligne brouillon « + Ajouter une transaction » (AC-3.1) ---
interface Draft {
  type: TransactionType;
  date: string;
  amountText: string;
  categoryId: string;
  transferAccountId: string;
  payee: string;
  note: string;
}
const draft = ref<Draft | null>(null);

function startDraft(): void {
  draft.value = { type: 'expense', date: currentDateKey(), amountText: '', categoryId: '', transferAccountId: '', payee: '', note: '' };
  editing.value = null;
}

function onDraftTypeChange(t: TransactionType): void {
  if (!draft.value) return;
  draft.value.type = t;
  draft.value.categoryId = '';
  draft.value.transferAccountId = '';
}

async function saveDraft(): Promise<void> {
  const d = draft.value;
  if (d === null) return;
  const mins = parseAmountInput(d.amountText);
  if (mins === null || mins <= 0) {
    store.error = 'Saisissez un montant valide (ex. 12,34).';
    return;
  }
  if (d.type === 'expense' && !d.categoryId && account.value?.on_budget) {
    store.error = 'Une dépense d\'un compte du budget exige une enveloppe.';
    return;
  }
  if (d.type === 'transfer') {
    if (!d.transferAccountId) {
      store.error = 'Un transfert nécessite un compte destination.';
      return;
    }
    if (d.transferAccountId === accountId.value) {
      store.error = 'Le compte destination doit être différent du compte source.';
      return;
    }
  }
  try {
    await store.addTransaction({
      account_id: accountId.value,
      category_id: d.type === 'transfer' ? null : d.categoryId || null,
      transfer_account_id: d.type === 'transfer' ? d.transferAccountId : null,
      date: d.date,
      amount_mins: mins, // grandeur positive ; le backend applique la convention de signe (A3)
      type: d.type,
      note: d.note || null,
      payee: d.payee || null,
    });
    draft.value = null;
  } catch (e) {
    setError(e);
  }
}

// --- suppression avec confirmation (AC-3.5) ---
const confirmDelete = ref<Transaction | null>(null);

async function doDelete(): Promise<void> {
  const t = confirmDelete.value;
  if (t === null) return;
  confirmDelete.value = null;
  try {
    await store.removeTransaction(t.id);
  } catch (e) {
    setError(e);
  }
}

// --- réconciliation : marque toutes les transactions non réglées comme réglées ---
const reconcileOpen = ref(false);
async function confirmReconcile(): Promise<void> {
  const uncleared = accountRows.value.filter((t) => !t.cleared);
  for (const t of uncleared) {
    await store.updateTransaction(t.id, { cleared: true });
  }
  store.info = uncleared.length
    ? `${uncleared.length} transaction(s) marquée(s) réglée(s)`
    : 'Aucune transaction non réglée';
  reconcileOpen.value = false;
}

async function toggleCleared(t: Transaction): Promise<void> {
  try {
    await store.updateTransaction(t.id, { cleared: !t.cleared });
  } catch (e) {
    setError(e);
  }
}

// --- Import relevé bancaire LCL + fusion manuelle (SPEC §8) ---
const fileInput = ref<HTMLInputElement | null>(null);
const importReportOpen = ref(false);
const mergeSel = ref<string[]>([]);

/** Vrai s'il existe des lignes d'origine bancaire dans la vue courante. */
const hasBankRows = computed(() => rows.value.some((t) => t.source === 'bank'));

/** Ligne bancaire à classer : dépense d'origine « bank » sans enveloppe. */
function needsCategory(t: Transaction): boolean {
  return t.source === 'bank' && t.type === 'expense' && !t.category_id;
}

function pickFile(): void {
  fileInput.value?.click();
}

function toggleMerge(id: string): void {
  const i = mergeSel.value.indexOf(id);
  if (i === -1) mergeSel.value.push(id);
  else mergeSel.value.splice(i, 1);
}

/** Paire de fusion valide : exactement une transaction manuelle + une importée. */
const mergePair = computed<{ keep: Transaction; merge: Transaction } | null>(() => {
  const sel = rows.value.filter((t) => mergeSel.value.includes(t.id));
  const manual = sel.filter((t) => t.source !== 'bank');
  const bank = sel.filter((t) => t.source === 'bank');
  return manual.length === 1 && bank.length === 1
    ? { keep: manual[0] as Transaction, merge: bank[0] as Transaction }
    : null;
});

async function onImportFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file === undefined) return;
  try {
    const text = await file.text();
    await store.importBankFile(accountId.value, text);
    importReportOpen.value = true;
  } catch (err) {
    setError(err);
  } finally {
    input.value = ''; // permet de réimporter le même fichier
  }
}

async function doMerge(): Promise<void> {
  const pair = mergePair.value;
  if (pair === null) return;
  try {
    await store.mergeTransactions(pair.keep.id, pair.merge.id);
    mergeSel.value = [];
  } catch (err) {
    setError(err);
  }
}

loadPrefs();

onMounted(() => {
  void store.init();
});
</script>

<template>
  <div v-if="account" class="register-view">
    <div class="section-head">
      <h1>{{ account.name }}</h1>
      <span class="badge">Solde travail : {{ formatMins(workingBalance) }}</span>
    </div>

    <AppAlerts />

    <div class="card register-card">
      <!-- AC-2 : barre d'outils recherche + filtre de dates + contrôles de colonnes (C3) -->
      <div class="register-toolbar">
        <input
          type="search"
          class="search-input"
          aria-label="Rechercher (bénéficiaire, note)"
          placeholder="Rechercher (bénéficiaire, note)…"
          v-model="search"
        />
        <select aria-label="Filtrer par date" v-model="datePreset">
          <option value="all">Toutes les dates</option>
          <option value="this">Ce mois-ci</option>
          <option value="last">Le mois dernier</option>
          <option value="year">Cette année</option>
        </select>
        <div class="import-control">
          <input ref="fileInput" type="file" accept=".csv,text/csv,text/plain" style="display: none" @change="onImportFile" />
          <button type="button" class="secondary" title="Importer un relevé bancaire LCL (CSV)" @click="pickFile">
            Importer un relevé
          </button>
        </div>
        <div class="toolbar-spacer" />
        <div class="cols-menu">
          <button type="button" class="secondary" :aria-expanded="colsOpen" aria-haspopup="true" @click="colsOpen = !colsOpen">
            Colonnes
          </button>
          <template v-if="colsOpen">
            <div class="menu-scrim" @click="colsOpen = false" />
            <div class="cols-pop">
              <label class="check"><input type="checkbox" v-model="visibleCols.category" /> Enveloppe</label>
              <label class="check"><input type="checkbox" v-model="visibleCols.note" /> Note</label>
              <button type="button" class="secondary" :disabled="!hasCustomWidths" @click="resetWidths">
                Réinitialiser les largeurs
              </button>
            </div>
          </template>
        </div>
        <button
          type="button"
          class="secondary"
          :aria-pressed="denseMode"
          title="Densité des lignes (compact / normal)"
          @click="denseMode = !denseMode"
        >
          Densité
        </button>
      </div>

      <!-- AC1.4 : conteneur de scroll accessible au clavier -->
      <div class="register-scroll" tabindex="0" role="region" aria-label="Transactions du compte">
        <table class="register" :class="{ dense: denseMode }">
          <thead>
            <tr>
              <th v-if="hasBankRows" class="merge-col" title="Sélectionner pour fusionner" />
              <th class="cleared-col" title="Réglée">R</th>
              <th class="date-col">Date</th>
              <th :style="widthStyle('payee')">
                Bénéficiaire<span class="col-resizer" @mousedown="startResize('payee', $event)" @dblclick="resetCol('payee')" />
              </th>
              <th v-if="visibleCols.category" :style="widthStyle('category')">
                Enveloppe<span class="col-resizer" @mousedown="startResize('category', $event)" @dblclick="resetCol('category')" />
              </th>
              <th v-if="visibleCols.note" :style="widthStyle('note')">
                Note<span class="col-resizer" @mousedown="startResize('note', $event)" @dblclick="resetCol('note')" />
              </th>
              <th class="num" :style="widthStyle('amount')">
                Montant<span class="col-resizer" @mousedown="startResize('amount', $event)" @dblclick="resetCol('amount')" />
              </th>
              <th class="actions-col" title="Actions" />
            </tr>
          </thead>
          <tbody>
            <!-- AC-3.1 : ligne brouillon en tête de liste -->
            <tr v-if="draft" class="draft-row">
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
              <td v-if="visibleCols.category" class="cell-editor">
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
              <td v-if="visibleCols.note">
                <input type="text" aria-label="Note" placeholder="Note" v-model="draft.note" />
              </td>
              <td class="num">
                <input type="text" class="num amount-input" inputmode="decimal" aria-label="Montant (€)" placeholder="0,00" v-model="draft.amountText" @keydown.enter="saveDraft" />
              </td>
              <td class="actions-col">
                <button type="button" @click="saveDraft">Enregistrer</button>
                <button type="button" class="secondary" @click="draft = null">Annuler</button>
              </td>
            </tr>

            <tr v-for="t in rows" :key="t.id" :class="{ uncleared: !t.cleared, 'needs-category': needsCategory(t) }">
              <td v-if="hasBankRows" class="merge-col">
                <input type="checkbox" :checked="mergeSel.includes(t.id)" :aria-label="`Sélectionner la transaction ${t.date} pour la fusionner`" @change="toggleMerge(t.id)" />
              </td>
              <td class="cleared-col">
                <input
                  type="checkbox"
                  :checked="t.cleared"
                  :aria-label="`Marquer ${t.date} ${t.payee ?? ''} comme réglée`"
                  @change="toggleCleared(t)"
                />
              </td>
              <!-- AC-3.3 : édition en place cellule par cellule -->
              <td v-if="isEditing(t, 'date')" class="date-col nowrap">
                <input type="date" aria-label="Date" v-model="editText" @change="commitText('date')" @keydown.esc="cancelEdit" />
              </td>
              <td v-else class="date-col nowrap editable" title="Modifier la date" @click="startEdit(t, 'date')">{{ t.date }}</td>

              <td v-if="isEditing(t, 'payee')">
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
              <td v-else class="editable" title="Modifier le bénéficiaire" @click="startEdit(t, 'payee')">{{ t.payee ?? '' }}</td>

              <td
                v-if="visibleCols.category"
                :class="{ 'cell-editor': isEditing(t, 'category'), editable: !isEditing(t, 'category') }"
                :title="isEditing(t, 'category') ? undefined : `Modifier le type / l'enveloppe`"
                @click="onCategoryCellClick(t)"
              >
                <template v-if="isEditing(t, 'category')">
                  <select aria-label="Type" :value="editType" @change="onEditTypeChange(($event.target as HTMLSelectElement).value as TransactionType)">
                    <option value="expense">Dépense</option>
                    <option value="income">Revenu</option>
                    <option value="transfer">Transfert</option>
                  </select>
                  <!-- Dépense ET revenu portent une enveloppe (FR-11) ; le transfert, une destination.
                       SPEC F3 : combobox fuzzy live ; la sélection émet change → commitCategory immédiat. -->
                  <FuzzyCombobox
                    v-if="editType !== 'transfer'"
                    label="Enveloppe"
                    empty-label="— enveloppe —"
                    :options="envelopeOptions"
                    :model-value="editCategory"
                    @update:model-value="editCategory = $event"
                    @change="commitCategory"
                  />
                  <FuzzyCombobox
                    v-else
                    label="Compte destination"
                    empty-label="— destination —"
                    :options="accountOptions"
                    :model-value="editTransfer"
                    @update:model-value="editTransfer = $event"
                    @change="commitCategory"
                  />
                </template>
                <template v-else>
                  <span :class="{ 'transfer-cell': t.type === 'transfer' }" class="cell-body">
                    <template v-if="t.type === 'transfer'">
                      {{ t.account_id === accountId ? '→' : '←' }} {{ accountName(counterpartyId(t)) }}
                    </template>
                    <template v-else-if="t.type === 'income'">{{ categoryName(t.category_id) || '—' }}</template>
                    <template v-else>
                      <span v-if="needsCategory(t)" class="badge-warn" title="À classer : aucune enveloppe assignée">à classer</span>
                      {{ categoryName(t.category_id) }}
                    </template>
                  </span>
                </template>
              </td>

              <td v-if="visibleCols.note" :class="{ editable: !isEditing(t, 'note') }" :title="isEditing(t, 'note') ? undefined : 'Modifier la note'" @click="onNoteCellClick(t)">
                <template v-if="isEditing(t, 'note')">
                  <input type="text" aria-label="Note" v-model="editText" @keydown.enter="commitText('note')" @blur="commitText('note')" @keydown.esc="cancelEdit" />
                </template>
                <template v-else>
                  <span class="cell-body">{{ t.note ?? '' }}</span>
                </template>
              </td>

              <!-- SPEC C2 AC2.2 : colonne « Montant » fusionnée, signée -->
              <td v-if="isEditing(t, 'amount')" class="num">
                <input type="text" class="num amount-input" inputmode="decimal" aria-label="Montant (€)" v-model="editText" @keydown.enter="commitAmount" @blur="commitAmount" @keydown.esc="cancelEdit" />
              </td>
              <td v-else class="num editable" title="Modifier le montant" @click="startEdit(t, 'amount')">
                <span :class="{ negative: viewAmount(t) < 0 }">{{ formatMins(viewAmount(t)) }}</span>
              </td>

              <td class="actions-col">
                <button type="button" class="icon-btn" :aria-label="`Supprimer la transaction ${t.date}`" title="Supprimer la transaction" @click="confirmDelete = t">
                  <IconAction name="trash" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="rows.length === 0" class="muted empty-note">Aucune transaction{{ search || datePreset !== 'all' ? ' pour ces filtres' : '' }}.</p>
      </div>
    </div>

    <!-- AC-3.1 : bouton bas de page façon YNAB4 -->
    <div class="register-footer">
      <button class="add-transaction" @click="startDraft">+ Ajouter une transaction</button>
      <button
        v-if="hasBankRows"
        class="secondary merge-btn"
        :disabled="mergePair === null"
        title="Fusionner : sélectionnez exactement une transaction manuelle et une importée"
        @click="doMerge"
      >
        Fusionner{{ mergeSel.length > 0 ? ` (${mergeSel.length})` : '' }}
      </button>
      <div class="reconcile-footer">
        <button class="secondary" @click="reconcileOpen = true">Réconcilier le compte</button>
        <div class="footer-figures">
          <span class="fig"><span class="lbl">Solde réglé</span> <strong>{{ formatMins(clearedBalance) }}</strong></span>
          <span class="op">+</span>
          <span class="fig"><span class="lbl">Non réglées</span> <strong :class="{ negative: unclearedSum !== 0 }">{{ formatMins(unclearedSum) }}</strong></span>
          <span class="op">=</span>
          <span class="fig"><span class="lbl">Solde travail</span> <strong>{{ formatMins(workingBalance) }}</strong></span>
        </div>
      </div>
    </div>

    <!-- AC-3.5 : confirmation de suppression (modale accessible partagée, C4.3) -->
    <AppModal v-if="confirmDelete" title="Supprimer cette transaction ?" @close="confirmDelete = null">
      <p>
        {{ confirmDelete.date }} — {{ confirmDelete.payee || '(sans bénéficiaire)' }} —
        {{ formatMins(viewAmount(confirmDelete)) }}
      </p>
      <div class="modal-actions">
        <button class="secondary" @click="confirmDelete = null">Annuler</button>
        <button @click="doDelete">Supprimer</button>
      </div>
    </AppModal>

    <AppModal v-if="reconcileOpen" :title="`Réconcilier « ${account.name} » ?`" @close="reconcileOpen = false">
      <p>
        Marquer toutes les transactions non réglées ({{ formatMins(unclearedSum) }}) comme réglées.
        Solde réglé après : {{ formatMins(clearedBalance + unclearedSum) }}.
      </p>
      <div class="modal-actions">
        <button class="secondary" @click="reconcileOpen = false">Annuler</button>
        <button @click="confirmReconcile">Réconcilier</button>
      </div>
    </AppModal>

    <!-- Import relevé bancaire LCL : rapport (SPEC §8) -->
    <AppModal v-if="importReportOpen && store.bankReport" title="Import relevé bancaire" @close="importReportOpen = false">
      <div class="import-report">
        <p>
          Période du {{ store.bankReport.period.from }} au {{ store.bankReport.period.to }} —
          {{ store.bankReport.file_transactions }} ligne(s) lues dans le fichier.
        </p>
        <p>
          <strong>{{ store.bankReport.matched.length }}</strong> appariée(s) et réglée(s) ·
          <strong>{{ store.bankReport.created.length }}</strong> créée(s), à classer et non réglée(s) ·
          <strong>{{ store.bankReport.ambiguous.length }}</strong> ambiguë(s).
        </p>
        <p v-if="store.bankReport.bank_id_mismatch" class="warn-text">
          ⚠ L'identifiant bancaire du relevé ne correspond pas à celui du compte — import effectué quand même (contrôle souple).
        </p>
        <div class="modal-actions">
          <button @click="importReportOpen = false">Fermer</button>
        </div>
      </div>
    </AppModal>
  </div>
  <div v-else class="card">Compte introuvable.</div>
</template>

<style scoped>
/* SPEC C1/C2 : la vue remplit le canvas ; la grille défile en interne (en-tête sticky). */
.register-view { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; padding: 16px 24px; }
.register-card { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0; overflow: hidden; margin-bottom: 0; }
.register-toolbar {
  display: flex; gap: 10px; align-items: center; padding: 10px 12px;
  border-bottom: 1px solid var(--border); background: var(--card);
}
.register-toolbar .search-input { flex: 1; min-width: 180px; }
.toolbar-spacer { flex: 1; }
.cols-menu { position: relative; }
.menu-scrim { position: fixed; inset: 0; z-index: 10; }
.cols-pop {
  position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 180px;
  background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 10px;
  display: flex; flex-direction: column; gap: 6px; box-shadow: 0 12px 32px rgb(0 0 0 / 0.18);
}
.cols-pop .check { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--text); }
.register-scroll { flex: 1; min-height: 0; overflow: auto; }
.empty-note { padding: 10px 12px; margin: 0; }

/* SPEC C2 : grille pleine largeur, en-tête sticky, colonnes R/Date figées. */
table.register { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; }
table.register th, table.register td { border-bottom: 1px solid var(--border); }
table.register thead th { position: sticky; top: 0; z-index: 3; background: var(--card); }
table.register th.cleared-col, table.register td.cleared-col { position: sticky; left: 0; z-index: 2; background: var(--card); width: 34px; text-align: center; }
table.register th.date-col, table.register td.date-col { position: sticky; left: 34px; z-index: 2; background: var(--card); width: 108px; }
table.register thead th.cleared-col, table.register thead th.date-col { z-index: 4; }
table.register tr.draft-row td { background: var(--draft-bg); }
table.register td.nowrap { white-space: nowrap; }
table.register td.editable { cursor: pointer; }
table.register td.editable:hover { background: var(--cell-hover); }
/* Colonnes à texte tronqué avec ellipse (grille type tableur, layout fixed). */
table.register td.editable { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
table.register td > .cell-body { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
table.register thead th { position: sticky; }
table.register th .col-resizer {
  position: absolute; top: 0; right: 0; width: 7px; height: 100%; cursor: col-resize;
}
table.register td.transfer-cell { color: var(--muted); }
table.register input.amount-input { width: 90px; text-align: right; }
table.register td input, table.register td select { max-width: 100%; min-width: 0; }
table.register td.cell-editor { display: flex; gap: 6px; align-items: center; }
/* SPEC C3 AC3.3 : densité compacte. */
table.register.dense th, table.register.dense td { padding: 3px 8px; font-size: 0.85rem; }

.register-footer { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.add-transaction { border-radius: 999px; padding: 6px 14px; font-size: 0.85rem; }
.reconcile-footer {
  display: flex; align-items: center; justify-content: flex-end; gap: 16px; flex-wrap: wrap;
  background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 10px 16px;
}
.footer-figures { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.footer-figures .lbl { color: var(--muted); font-size: 0.8rem; }
.footer-figures .op { color: var(--muted); }

/* --- Import relevé bancaire LCL + fusion manuelle (SPEC §8) --- */
.import-control { display: flex; align-items: center; }
table.register th.merge-col, table.register td.merge-col { width: 30px; text-align: center; }
table.register tr.needs-category td.cleared-col { box-shadow: inset 3px 0 0 var(--warn-accent, #b45309); }
.badge-warn {
  display: inline-block; margin-right: 6px; padding: 1px 7px; border-radius: 999px;
  background: var(--warn-bg, #fde8d0); color: var(--warn-text, #8a4b08);
  font-size: 0.72rem; font-weight: 600; white-space: nowrap; vertical-align: middle;
}
.merge-btn { border-radius: 999px; padding: 6px 14px; font-size: 0.85rem; }
.import-report p { margin: 0 0 8px; }
.warn-text { color: var(--warn-text, #b45309); font-weight: 600; }
</style>