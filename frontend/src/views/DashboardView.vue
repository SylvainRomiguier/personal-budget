<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { formatMins } from '../utils/money.js';
import { shiftMonth, monthLabel } from '../utils/dates.js';
import { accountBalanceMins } from '../utils/balance.js';

const store = useBudgetStore();
onMounted(() => { void store.init(); });

const balances = computed(() =>
  store.openAccounts.map((a) => ({ ...a, balance: accountBalanceMins(a, store.transactions) })),
);
const rta = computed(() => store.readyToAssign?.ready_to_assign_mins ?? 0);
const rtaNegative = computed(() => rta.value < 0);

function previousMonth(): void {
  store.setMonth(shiftMonth(store.month, -1));
  void store.loadMonthData();
}
function nextMonth(): void {
  store.setMonth(shiftMonth(store.month, 1));
  void store.loadMonthData();
}
</script>

<template>
  <section>
    <div class="month-nav">
      <button class="secondary" aria-label="Mois précédent" @click="previousMonth">‹</button>
      <h1>{{ monthLabel(store.month) }}</h1>
      <button class="secondary" aria-label="Mois suivant" @click="nextMonth">›</button>
    </div>

    <div v-if="store.error" class="alert error" role="alert">{{ store.error }}</div>
    <div v-if="store.info" class="alert info" role="status">{{ store.info }}</div>

    <div class="card">
      <h2>Ready to Assign</h2>
      <p style="font-size: 1.6rem; margin: 4px 0" :class="{ negative: rtaNegative, positive: !rtaNegative }">
        {{ formatMins(rta) }}
      </p>
      <p v-if="store.readyToAssign" class="muted">
        Revenus du mois : {{ formatMins(store.readyToAssign.income_mins) }} ·
        Alloué : {{ formatMins(store.readyToAssign.allocated_mins) }}
      </p>
      <p v-if="rtaNegative" class="alert warn" role="alert">
        ⚠️ Vous avez alloué plus que vos revenus ce mois-ci — le Ready to Assign est négatif. Rien n'est bloqué, mais ça mérite votre attention.
      </p>
    </div>

    <div class="card">
      <h2>Soldes des comptes</h2>
      <p v-if="balances.length === 0" class="muted">
        Aucun compte pour l'instant — créez-en un dans « Comptes &amp; enveloppes ».
      </p>
      <table v-else>
        <thead>
          <tr><th>Compte</th><th class="num">Solde initial</th><th class="num">Solde</th></tr>
        </thead>
        <tbody>
          <tr v-for="a in balances" :key="a.id">
            <td>{{ a.name }}</td>
            <td class="num">{{ formatMins(a.opening_balance_mins) }}</td>
            <td class="num" :class="{ negative: a.balance < 0 }">{{ formatMins(a.balance) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
