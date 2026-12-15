<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import IconAction from '../components/IconAction.vue';
import { formatMins } from '../utils/money.js';
import { currentMonthKey, lastDayOfMonth } from '../utils/dates.js';

const store = useBudgetStore();
onMounted(() => { void store.init(); });

const from = ref(`${currentMonthKey()}-01`);
const to = ref(lastDayOfMonth(currentMonthKey()));
const loaded = ref(false);

interface ReportRow {
  categoryId: string;
  label: string;
  totalMins: number;
  count: number;
}

const rows = computed<ReportRow[]>(() => {
  const names = new Map(store.categories.map((c) => [c.id, c.name]));
  const totals = new Map<string, { total: number; count: number }>();
  for (const t of store.transactions) {
    if (t.type !== 'expense') continue;
    if (t.date < from.value || t.date > to.value) continue;
    const key = t.category_id ?? '(sans enveloppe)';
    const entry = totals.get(key) ?? { total: 0, count: 0 };
    entry.total += Math.abs(t.amount_mins);
    entry.count += 1;
    totals.set(key, entry);
  }
  return [...totals.entries()]
    .map(([categoryId, v]) => ({
      categoryId,
      label: categoryId === '(sans enveloppe)' ? categoryId : (names.get(categoryId) ?? '(enveloppe supprimée)'),
      totalMins: v.total,
      count: v.count,
    }))
    .sort((a, b) => b.totalMins - a.totalMins);
});

const grandTotal = computed(() => rows.value.reduce((sum, r) => sum + r.totalMins, 0));

// CR-3 FR-14 : part du total par enveloppe (barre de progression, comme % USED de l'affiche).
function pctOf(r: ReportRow): number {
  return grandTotal.value > 0 ? Math.round((r.totalMins / grandTotal.value) * 100) : 0;
}

async function load(): Promise<void> {
  await store.loadTransactions({ from: from.value || undefined, to: to.value || undefined, type: 'expense' });
  loaded.value = true;
}
</script>

<template>
  <section>
    <h1>Rapport — dépenses par enveloppe</h1>
    <div v-if="store.error" class="alert error" role="alert">{{ store.error }}</div>

    <div class="card">
      <form class="form-row" @submit.prevent="load">
        <div>
          <label for="r-from">Du</label>
          <input id="r-from" type="date" v-model="from" required />
        </div>
        <div>
          <label for="r-to">Au</label>
          <input id="r-to" type="date" v-model="to" required />
        </div>
        <div>
          <button type="submit">Calculer</button>
        </div>
      </form>
    </div>

    <div class="card card--purple">
      <div class="section-head">
        <span class="icon-badge ib-purple"><IconAction name="target" :size="16" /></span>
        <h2>Dépenses par enveloppe</h2>
        <p class="sub">Part du total et montant par enveloppe sur la période</p>
      </div>
      <p v-if="!loaded" class="muted">Choisissez une période puis « Calculer ».</p>
      <template v-else>
        <p v-if="rows.length === 0" class="muted">Aucune dépense sur la période.</p>
        <table v-else class="banded banded-purple">
          <thead>
            <tr><th>Enveloppe</th><th class="num">Nb</th><th class="num">Total dépenses</th><th class="num">% du total</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.categoryId">
              <td>{{ r.label }}</td>
              <td class="num">{{ r.count }}</td>
              <td class="num">{{ formatMins(r.totalMins) }}</td>
              <td class="num">
                <span class="bar" role="img" :aria-label="`${pctOf(r)} % du total`"><span :style="{ width: `${pctOf(r)}%` }"></span></span>
                {{ pctOf(r) }} %
              </td>
            </tr>
            <tr class="total-row">
              <th>Total</th>
              <th class="num"></th>
              <th class="num">{{ formatMins(grandTotal) }}</th>
              <th class="num"></th>
            </tr>
          </tbody>
        </table>
      </template>
    </div>
  </section>
</template>