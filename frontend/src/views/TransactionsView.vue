<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { formatMins } from '../utils/money.js';
import { currentDateKey, lastDayOfMonth, currentMonthKey } from '../utils/dates.js';
import type { TransactionType } from '../api/types.js';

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

    <div class="card">
      <p v-if="store.transactions.length === 0" class="muted">Aucune transaction{{ applied ? ' pour ces filtres' : '' }}.</p>
      <table v-else>
        <thead>
          <tr><th>Date</th><th>Compte</th><th>Enveloppe</th><th>Type</th><th class="num">Montant</th><th>Note</th><th>Actions</th></tr>
        </thead>
        <tbody>
          <tr v-for="t in store.transactions" :key="t.id">
            <td>{{ t.date }}</td>
            <td>{{ accountName(t.account_id) }}</td>
            <td>{{ categoryName(t.category_id) }}</td>
            <td>
              <span v-if="t.type === 'expense'">Dépense</span>
              <span v-else-if="t.type === 'income'">Revenu</span>
              <span v-else>Transfert</span>
            </td>
            <td class="num" :class="{ negative: t.amount_mins < 0 }">{{ formatMins(t.amount_mins) }}</td>
            <td>{{ t.note ?? '' }}</td>
            <td><button type="button" class="danger" @click="remove(t.id)">Supprimer</button></td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>