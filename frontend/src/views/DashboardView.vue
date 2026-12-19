<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import IconAction from '../components/IconAction.vue';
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
// CR-3 FR-14 : cartes KPI du Tableau de bord (comme OVERVIEW DASHBOARD de l'affiche de référence).
const incomeMins = computed(() => store.readyToAssign?.income_mins ?? 0);
const allocatedMins = computed(() => store.readyToAssign?.allocated_mins ?? 0);
const totalBalanceMins = computed(() => balances.value.reduce((sum, b) => sum + b.balance, 0));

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

    <div class="kpi-row">
      <div class="kpi kpi--green">
        <span class="icon-badge ib-green"><IconAction name="wallet" :size="20" /></span>
        <div>
          <p class="label">Ready to Assign</p>
          <p class="value" :class="{ negative: rtaNegative, positive: !rtaNegative }">{{ formatMins(rta) }}</p>
        </div>
      </div>
      <div class="kpi kpi--blue">
        <span class="icon-badge ib-blue"><IconAction name="chart" :size="20" /></span>
        <div>
          <p class="label">Revenus du mois</p>
          <p class="value">{{ formatMins(incomeMins) }}</p>
        </div>
      </div>
      <div class="kpi kpi--orange">
        <span class="icon-badge ib-orange"><IconAction name="target" :size="20" /></span>
        <div>
          <p class="label">Alloué</p>
          <p class="value">{{ formatMins(allocatedMins) }}</p>
        </div>
      </div>
      <div class="kpi kpi--purple">
        <span class="icon-badge ib-purple"><IconAction name="grid" :size="20" /></span>
        <div>
          <p class="label">Solde total</p>
          <p class="value">{{ formatMins(totalBalanceMins) }}</p>
        </div>
      </div>
    </div>

    <p v-if="rtaNegative" class="alert warn" role="alert">
      ⚠️ Vous avez alloué plus que vos revenus ce mois-ci — le Ready to Assign est négatif. Rien n'est bloqué, mais ça mérite votre attention.
    </p>

    <div class="card card--teal">
      <div class="section-head">
        <span class="icon-badge ib-teal"><IconAction name="grid" :size="16" /></span>
        <h2>Soldes des comptes</h2>
        <p class="sub">Solde initial et solde courant par compte</p>
      </div>
      <p v-if="balances.length === 0" class="muted">
        Aucun compte pour l'instant — créez-en un dans « Comptes &amp; enveloppes ».
      </p>
      <table v-else class="banded banded-teal">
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
