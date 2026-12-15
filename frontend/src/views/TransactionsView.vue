<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { formatMins, parseAmountInput } from '../utils/money.js';
import IconAction from '../components/IconAction.vue';
import { currentDateKey, lastDayOfMonth, currentMonthKey } from '../utils/dates.js';
import type { Transaction, TransactionType } from '../api/types.js';

const store = useBudgetStore();
onMounted(() => { void store.init(); });

const accountId = ref('');
const categoryId = ref('');
const from = ref('');
const to = ref('');
const type = ref<'' | TransactionType>('');
const q = ref('');
const applied = ref(false);

const accountName = computed(() => {
  const map = new Map(store.accounts.map((a) => [a.id, a.name]));
  return (id: string) => map.get(id) ?? '(compte inconnu)';
});
const categoryName = computed(() => {
  const map = new Map(store.categories.map((c) => [c.id, c.name]));
  return (id: string | null) => (id === null ? '—' : (map.get(id) ?? '(enveloppe supprimée)'));
});

function applyFilters(): void {
  applied.value = true;
  void store.loadTransactions({
    account_id: accountId.value || undefined,
    category_id: categoryId.value || undefined,
    from: from.value || undefined,
    to: to.value || undefined,
    type: type.value || undefined,
    q: q.value || undefined,
  });
}

function resetFilters(): void {
  accountId.value = '';
  categoryId.value = '';
  from.value = '';
  to.value = '';
  type.value = '';
  q.value = '';
  applied.value = false;
  void store.loadTransactions({});
}

async function remove(id: string): Promise<void> {
  try {
    await store.removeTransaction(id);
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

// --- édition d'une transaction (CR-2 FR-11) : petite boîte de dialogue ---

const editing = ref<Transaction | null>(null);
const eDate = ref('');
const eAccount = ref('');
const eCategory = ref('');
const eType = ref<'' | TransactionType>('');
const ePayee = ref('');
const eNote = ref('');
const eAmountText = ref('');
const dialogRef = ref<HTMLElement | null>(null);

function openEdit(t: Transaction): void {
  editing.value = t;
  eDate.value = t.date;
  eAccount.value = t.account_id;
  eCategory.value = t.category_id ?? '';
  eType.value = t.type;
  ePayee.value = t.payee ?? '';
  eNote.value = t.note ?? '';
  eAmountText.value = formatMins(Math.abs(t.amount_mins)).replace(' €', '');
  void nextTick(() => dialogRef.value?.querySelector<HTMLInputElement>('input, select')?.focus());
}

function cancelEdit(): void {
  editing.value = null;
}

async function saveEdit(): Promise<void> {
  const t = editing.value;
  if (!t) return;
  const mins = parseAmountInput(eAmountText.value);
  if (mins === null || mins <= 0) {
    store.error = 'Saisissez un montant valide (ex. 12,34).';
    return;
  }
  try {
    await store.updateTransaction(t.id, {
      date: eDate.value,
      account_id: eAccount.value,
      category_id: eType.value === 'expense' ? eCategory.value || null : null,
      // transfer_account_id volontairement absent : le backend le laisse inchangé (SEC-1)
      type: eType.value,
      payee: ePayee.value || null,
      note: eNote.value || null,
      amount_mins: mins, // grandeur positive ; le backend applique la convention de signe (A3)
    });
    editing.value = null;
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}
</script>

<template>
  <section>
    <h1>Transactions</h1>
    <div v-if="store.error" class="alert error" role="alert">{{ store.error }}</div>
    <div v-if="store.info" class="alert info" role="status">{{ store.info }}</div>

    <div class="card">
      <form class="form-row" @submit.prevent="applyFilters">
        <div>
          <label for="f-account">Compte</label>
          <select id="f-account" v-model="accountId">
            <option value="">Tous</option>
            <option v-for="a in store.accounts" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
        </div>
        <div>
          <label for="f-category">Enveloppe</label>
          <select id="f-category" v-model="categoryId">
            <option value="">Toutes</option>
            <option v-for="c in store.categories" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
        </div>
        <div>
          <label for="f-from">Du</label>
          <input id="f-from" type="date" v-model="from" />
        </div>
        <div>
          <label for="f-to">Au</label>
          <input id="f-to" type="date" v-model="to" />
        </div>
        <div>
          <label for="f-type">Type</label>
          <select id="f-type" v-model="type">
            <option value="">Tous</option>
            <option value="expense">Dépense</option>
            <option value="income">Revenu</option>
            <option value="transfer">Transfert</option>
          </select>
        </div>
        <div>
          <label for="f-q">Recherche</label>
          <input id="f-q" type="text" v-model="q" placeholder="Note…" />
        </div>
        <div>
          <button type="submit">Filtrer</button>
          <button type="button" class="secondary" @click="resetFilters">Réinitialiser</button>
        </div>
      </form>
    </div>

    <div class="card card--blue">
      <div class="section-head">
        <span class="icon-badge ib-blue"><IconAction name="chart" :size="16" /></span>
        <h2>Liste des transactions</h2>
        <p class="sub">Dépenses, revenus et transferts — actions en icônes</p>
      </div>
      <p v-if="store.transactions.length === 0" class="muted">Aucune transaction{{ applied ? ' pour ces filtres' : '' }}.</p>
      <table v-else class="banded banded-blue">
        <thead>
          <tr><th>Date</th><th>Compte</th><th>Enveloppe</th><th>Bénéficiaire</th><th>Type</th><th class="num">Montant</th><th>Note</th><th>Actions</th></tr>
        </thead>
        <tbody>
          <tr v-for="t in store.transactions" :key="t.id">
            <td>{{ t.date }}</td>
            <td>{{ accountName(t.account_id) }}</td>
            <td>{{ categoryName(t.category_id) }}</td>
            <td>{{ t.payee ?? '' }}</td>
            <td>
              <span v-if="t.type === 'expense'">Dépense</span>
              <span v-else-if="t.type === 'income'">Revenu</span>
              <span v-else>Transfert</span>
            </td>
            <td class="num" :class="{ negative: t.amount_mins < 0 }">{{ formatMins(t.amount_mins) }}</td>
            <td>{{ t.note ?? '' }}</td>
            <td>
              <button type="button" class="icon-btn" :aria-label="`Modifier la transaction ${t.date}`" title="Modifier la transaction" @click="openEdit(t)">
                <IconAction name="edit" />
              </button>
              <button type="button" class="icon-btn" :aria-label="`Supprimer la transaction ${t.date}`" title="Supprimer la transaction" @click="remove(t.id)">
                <IconAction name="trash" />
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div
      v-if="editing"
      ref="dialogRef"
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Modifier la transaction"
      @keydown.esc="cancelEdit"
    >
      <form class="modal" @submit.prevent="saveEdit">
        <h2>Modifier la transaction</h2>
        <div class="form-row">
          <div>
            <label for="ed-date">Date</label>
            <input id="ed-date" type="date" v-model="eDate" required />
          </div>
          <div>
            <label for="ed-amount">Montant (€)</label>
            <input id="ed-amount" class="num" type="text" inputmode="decimal" v-model="eAmountText" required />
          </div>
          <div>
            <label for="ed-type">Type</label>
            <select id="ed-type" v-model="eType">
              <option value="expense">Dépense</option>
              <option value="income">Revenu</option>
              <option value="transfer">Transfert</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div>
            <label for="ed-account">Compte</label>
            <select id="ed-account" v-model="eAccount" required>
              <option v-for="a in store.accounts" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select>
          </div>
          <div v-if="eType === 'expense'">
            <label for="ed-category">Enveloppe</label>
            <select id="ed-category" v-model="eCategory">
              <optgroup v-for="g in store.groups" :key="g.id" :label="g.name">
                <option v-for="c in store.categories.filter((x) => x.group_id === g.id && !x.deleted_at)" :key="c.id" :value="c.id">{{ c.name }}</option>
              </optgroup>
            </select>
          </div>
          <div>
            <label for="ed-payee">Bénéficiaire</label>
            <input id="ed-payee" type="text" v-model="ePayee" placeholder="Facultatif" />
          </div>
          <div>
            <label for="ed-note">Note</label>
            <input id="ed-note" type="text" v-model="eNote" placeholder="Facultatif" />
          </div>
        </div>
        <div class="modal-actions">
          <button type="submit">Enregistrer</button>
          <button type="button" class="secondary" @click="cancelEdit">Annuler</button>
        </div>
      </form>
    </div>
  </section>
</template>