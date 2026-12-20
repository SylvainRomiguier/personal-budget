<script setup lang="ts">
/**
 * Registre YNAB4 (/compte/:id) — SPEC.md C2/C3/C4 :
 * barre d'outils recherche + filtre de dates (client-side), édition en place cellule
 * par cellule (Entrée/blur valide, Échap annule), ligne brouillon « + Ajouter une
 * transaction » (dépense/revenu/transfert), suppression avec confirmation, colonne
 * réglée, pied de page « Solde réglé + Non réglées = Solde travail » + réconciliation.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useBudgetStore } from '../stores/budget.js';
import { accountBalanceMins } from '../utils/balance.js';
import { formatMins, parseAmountInput } from '../utils/money.js';
import { currentDateKey, currentMonthKey, shiftMonth } from '../utils/dates.js';
import IconAction from '../components/IconAction.vue';
import type { Transaction, TransactionType } from '../api/types.js';

type EditField = 'date' | 'payee' | 'note' | 'amount' | 'category';
type DatePreset = 'all' | 'this' | 'last' | 'year';

const route = useRoute();
const store = useBudgetStore();

const accountId = computed(() => String(route.params.id ?? ''));
const account = computed(() => store.allAccounts.find((a) => a.id === accountId.value));
const workingBalance = computed(() => (account.value ? accountBalanceMins(account.value, store.transactions) : 0));

// --- barre d'outils : recherche + filtre de dates (AC-2, client-side) ---
const search = ref('');
const datePreset = ref<DatePreset>('all');

// AC-2.4 : les filtres se réinitialisent au changement de compte.
watch(accountId, () => {
  search.value = '';
  datePreset.value = 'all';
  draft.value = null;
  editing.value = null;
});

// B1 : un transfert est une ligne unique (compte source + compte destination) ;
// il appartient aux DEUX registres (AC4.2) — on l'inclut quand le compte courant
// est l'une ou l'autre des deux parties.
const accountRows = computed(() =>
  store.transactions
    .filter(
      (t) =>
        t.account_id === accountId.value ||
        (t.type === 'transfer' && t.transfer_account_id === accountId.value),
    )
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
);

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

// B1 : montant affiché selon la perspective du compte courant — un transfert est un
// DÉBIT vu de la source, un CRÉDIT vu de la destination (la magnitude stockée est
// toujours positive ; le signe d'affichage dépend du côté où l'on regarde).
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
  const patch: Record<string, unknown> =
    type === 'expense'
      ? { type, category_id: editCategory.value || null, transfer_account_id: null }
      : type === 'transfer'
        ? { type, category_id: null, transfer_account_id: editTransfer.value }
        : { type, category_id: null, transfer_account_id: null };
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
      category_id: d.type === 'expense' ? d.categoryId || null : null,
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

    <div v-if="store.error" class="alert error" role="alert">{{ store.error }}</div>
    <div v-if="store.info" class="alert info" role="status">{{ store.info }}</div>

    <div class="card register-card">
      <!-- AC-2 : barre d'outils recherche + filtre de dates -->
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
      </div>

      <table class="register">
        <thead>
          <tr>
            <th class="cleared-col" title="Réglée">R</th>
            <th>Date</th>
            <th>Bénéficiaire</th>
            <th>Enveloppe</th>
            <th>Note</th>
            <th class="num">Débit</th>
            <th class="num">Crédit</th>
            <th class="actions-col" title="Actions"></th>
          </tr>
        </thead>
        <tbody>
          <!-- AC-3.1 : ligne brouillon en tête de liste -->
          <tr v-if="draft" class="draft-row">
            <td class="cleared-col"></td>
            <td class="nowrap">
              <input type="date" aria-label="Date" v-model="draft.date" />
            </td>
            <td>
              <input type="text" aria-label="Bénéficiaire" placeholder="Bénéficiaire" v-model="draft.payee" />
            </td>
            <td class="cell-editor">
              <select aria-label="Type" :value="draft.type" @change="onDraftTypeChange(($event.target as HTMLSelectElement).value as TransactionType)">
                <option value="expense">Dépense</option>
                <option value="income">Revenu</option>
                <option value="transfer">Transfert</option>
              </select>
              <select v-if="draft.type === 'expense'" aria-label="Enveloppe" v-model="draft.categoryId">
                <option value="">— enveloppe —</option>
                <optgroup v-for="g in store.groups" :key="g.id" :label="g.name">
                  <option v-for="c in store.categories.filter((x) => x.group_id === g.id && !x.deleted_at)" :key="c.id" :value="c.id">{{ c.name }}</option>
                </optgroup>
              </select>
              <select v-else-if="draft.type === 'transfer'" aria-label="Compte destination" v-model="draft.transferAccountId">
                <option value="">— destination —</option>
                <option v-for="a in store.openAccounts.filter((x) => x.id !== accountId)" :key="a.id" :value="a.id">{{ a.name }}</option>
              </select>
              <span v-else class="muted">Pas d'enveloppe</span>
            </td>
            <td>
              <input type="text" aria-label="Note" placeholder="Note" v-model="draft.note" />
            </td>
            <td class="num">
              <input type="text" class="num amount-input" inputmode="decimal" aria-label="Montant (€)" placeholder="0,00" v-model="draft.amountText" @keydown.enter="saveDraft" />
            </td>
            <td></td>
            <td class="actions-col">
              <button type="button" @click="saveDraft">Enregistrer</button>
              <button type="button" class="secondary" @click="draft = null">Annuler</button>
            </td>
          </tr>

          <tr v-for="t in rows" :key="t.id" :class="{ uncleared: !t.cleared }">
            <td class="cleared-col">
              <input
                type="checkbox"
                :checked="t.cleared"
                :aria-label="`Marquer ${t.date} ${t.payee ?? ''} comme réglée`"
                @change="toggleCleared(t)"
              />
            </td>
            <!-- AC-3.3 : édition en place cellule par cellule -->
            <td v-if="isEditing(t, 'date')" class="nowrap">
              <input type="date" aria-label="Date" v-model="editText" @change="commitText('date')" @keydown.esc="cancelEdit" />
            </td>
            <td v-else class="nowrap editable" title="Modifier la date" @click="startEdit(t, 'date')">{{ t.date }}</td>

            <td v-if="isEditing(t, 'payee')">
              <input type="text" aria-label="Bénéficiaire" v-model="editText" @keydown.enter="commitText('payee')" @blur="commitText('payee')" @keydown.esc="cancelEdit" />
            </td>
            <td v-else class="editable" title="Modifier le bénéficiaire" @click="startEdit(t, 'payee')">{{ t.payee ?? '' }}</td>

            <td v-if="isEditing(t, 'category')" class="cell-editor">
              <select aria-label="Type" :value="editType" @change="onEditTypeChange(($event.target as HTMLSelectElement).value as TransactionType)">
                <option value="expense">Dépense</option>
                <option value="income">Revenu</option>
                <option value="transfer">Transfert</option>
              </select>
              <select v-if="editType === 'expense'" aria-label="Enveloppe" v-model="editCategory" @change="commitCategory">
                <option value="">— enveloppe —</option>
                <optgroup v-for="g in store.groups" :key="g.id" :label="g.name">
                  <option v-for="c in store.categories.filter((x) => x.group_id === g.id && !x.deleted_at)" :key="c.id" :value="c.id">{{ c.name }}</option>
                </optgroup>
              </select>
              <select v-else-if="editType === 'transfer'" aria-label="Compte destination" v-model="editTransfer" @change="commitCategory">
                <option value="">— destination —</option>
                <option v-for="a in store.openAccounts.filter((x) => x.id !== accountId)" :key="a.id" :value="a.id">{{ a.name }}</option>
              </select>
              <span v-else class="muted">Pas d'enveloppe</span>
            </td>
            <td
              v-else
              class="editable"
              :class="{ 'transfer-cell': t.type === 'transfer' }"
              title="Modifier le type / l'enveloppe"
              @click="startEdit(t, 'category')"
            >
              <template v-if="t.type === 'transfer'">
                {{ t.account_id === accountId ? '→' : '←' }} {{ accountName(counterpartyId(t)) }}
              </template>
              <template v-else-if="t.type === 'income'">—</template>
              <template v-else>{{ categoryName(t.category_id) }}</template>
            </td>

            <td v-if="isEditing(t, 'note')">
              <input type="text" aria-label="Note" v-model="editText" @keydown.enter="commitText('note')" @blur="commitText('note')" @keydown.esc="cancelEdit" />
            </td>
            <td v-else class="editable" title="Modifier la note" @click="startEdit(t, 'note')">{{ t.note ?? '' }}</td>

            <td v-if="isEditing(t, 'amount')" class="num">
              <input type="text" class="num amount-input" inputmode="decimal" aria-label="Montant (€)" v-model="editText" @keydown.enter="commitAmount" @blur="commitAmount" @keydown.esc="cancelEdit" />
            </td>
            <td v-else class="num editable" title="Modifier le montant" @click="startEdit(t, 'amount')">{{ viewAmount(t) < 0 ? formatMins(-viewAmount(t)) : '' }}</td>
            <td class="num">{{ !isEditing(t, 'amount') && viewAmount(t) > 0 ? formatMins(viewAmount(t)) : '' }}</td>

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

    <!-- AC-3.1 : bouton bas de page façon YNAB4 -->
    <div class="register-footer">
      <button class="add-transaction" @click="startDraft">+ Ajouter une transaction</button>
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

    <!-- AC-3.5 : confirmation de suppression -->
    <div v-if="confirmDelete" class="modal-backdrop" @click.self="confirmDelete = null">
      <div class="modal">
        <h2>Supprimer cette transaction ?</h2>
        <p>
          {{ confirmDelete.date }} — {{ confirmDelete.payee || '(sans bénéficiaire)' }} —
          {{ formatMins(viewAmount(confirmDelete)) }}
        </p>
        <div class="modal-actions">
          <button class="secondary" @click="confirmDelete = null">Annuler</button>
          <button @click="doDelete">Supprimer</button>
        </div>
      </div>
    </div>

    <div v-if="reconcileOpen" class="modal-backdrop" @click.self="reconcileOpen = false">
      <div class="modal">
        <h2>Réconcilier « {{ account.name }} » ?</h2>
        <p>
          Marquer toutes les transactions non réglées ({{ formatMins(unclearedSum) }}) comme réglées.
          Solde réglé après : {{ formatMins(clearedBalance + unclearedSum) }}.
        </p>
        <div class="modal-actions">
          <button class="secondary" @click="reconcileOpen = false">Annuler</button>
          <button @click="confirmReconcile">Réconcilier</button>
        </div>
      </div>
    </div>
  </div>
  <div v-else class="card">Compte introuvable.</div>
</template>

<style scoped>
.register-view { display: flex; flex-direction: column; gap: 12px; }
.register-card { padding: 0; overflow: auto; max-height: 60vh; }
.register-toolbar {
  display: flex; gap: 10px; align-items: center; padding: 10px 12px;
  border-bottom: 1px solid var(--border); background: var(--card);
}
.register-toolbar .search-input { flex: 1; min-width: 180px; }
.empty-note { padding: 10px 12px; margin: 0; }
table.register th.cleared-col,
table.register td.cleared-col { width: 34px; text-align: center; }
table.register th.actions-col,
table.register td.actions-col { width: 90px; text-align: right; white-space: nowrap; }
table.register td.nowrap { white-space: nowrap; }
table.register tr.uncleared td { background: #fff7f6; }
table.register tr.draft-row td { background: #f2fbf4; }
table.register td.editable { cursor: pointer; }
table.register td.editable:hover { background: rgb(26 111 142 / 8%); }
table.register td.transfer-cell { color: var(--muted); }
table.register input.amount-input { width: 90px; text-align: right; }
table.register td.cell-editor { display: flex; gap: 6px; align-items: center; }
.register-footer {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
}
.add-transaction { border-radius: 999px; padding: 6px 14px; font-size: 0.85rem; }
.reconcile-footer {
  display: flex; align-items: center; justify-content: flex-end; gap: 16px; flex-wrap: wrap;
  background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 10px 16px;
}
.footer-figures { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.footer-figures .lbl { color: var(--muted); font-size: 0.8rem; }
.footer-figures .op { color: var(--muted); }
</style>