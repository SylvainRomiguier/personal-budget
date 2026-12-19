<script setup lang="ts">
/**
 * U3 — registre d'un compte (/compte/:id) : vue minimale (U5 ajoutera colonnes YNAB4,
 * bascule cleared, pied de page / réconciliation).
 */
import { computed, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { useBudgetStore } from '../stores/budget.js';
import { accountBalanceMins } from '../utils/balance.js';
import { formatMins } from '../utils/money.js';

const route = useRoute();
const store = useBudgetStore();

const accountId = computed(() => String(route.params.id ?? ''));
const account = computed(() => store.allAccounts.find((a) => a.id === accountId.value));
const balance = computed(() => (account.value ? accountBalanceMins(account.value, store.transactions) : 0));
const rows = computed(() =>
  store.transactions
    .filter((t) => t.account_id === accountId.value)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
);

function categoryName(id: string | null): string {
  if (!id) return '';
  return store.categories.find((c) => c.id === id)?.name ?? '';
}

onMounted(() => {
  void store.init();
});
</script>

<template>
  <div v-if="account">
    <div class="section-head">
      <h1>{{ account.name }}</h1>
      <span class="badge">Solde : {{ formatMins(balance) }}</span>
    </div>
    <div class="card">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Bénéficiaire</th>
            <th>Enveloppe</th>
            <th>Note</th>
            <th class="num">Débit</th>
            <th class="num">Crédit</th>
            <th>Réglée</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in rows" :key="t.id">
            <td>{{ t.date }}</td>
            <td>{{ t.payee ?? '' }}</td>
            <td>{{ categoryName(t.category_id) }}</td>
            <td>{{ t.note ?? '' }}</td>
            <td class="num" :class="{ negative: t.amount_mins < 0 }">{{ t.amount_mins < 0 ? formatMins(-t.amount_mins) : '' }}</td>
            <td class="num positive">{{ t.amount_mins > 0 ? formatMins(t.amount_mins) : '' }}</td>
            <td>{{ t.cleared ? '✓' : '' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  <div v-else class="card">Compte introuvable.</div>
</template>