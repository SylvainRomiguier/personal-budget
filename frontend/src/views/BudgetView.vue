<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { formatMins, parseAmountInput } from '../utils/money.js';
import { shiftMonth, monthLabel } from '../utils/dates.js';
import { applyTransfer, totalAllocated, type Allocations } from '../utils/transfer.js';

const store = useBudgetStore();
onMounted(() => { void store.init(); });

// Allocations locales (édition avant validation) — Record<categoryId, centimes>
const allocations = ref<Allocations>({});
watch(
  () => store.budget,
  (b) => {
    const next: Allocations = {};
    if (b) for (const g of b.groups) for (const c of g.categories) next[c.category_id] = c.allocated_mins;
    allocations.value = next;
  },
  { immediate: true },
);

// Formulaire de déplacement entre enveloppes
const transferSource = ref('');
const transferTarget = ref('');
const transferAmountText = ref('');
const transferError = ref<string | null>(null);

const activeCategoryOptions = computed(() =>
  store.groups.flatMap((g) =>
    store.activeCategories.filter((c) => c.group_id === g.id).map((c) => ({ id: c.id, label: `${g.name} › ${c.name}` })),
  ),
);

const localTotal = computed(() => totalAllocated(allocations.value));
const rta = computed(() => store.readyToAssign?.ready_to_assign_mins ?? 0);

function previousMonth(): void { store.setMonth(shiftMonth(store.month, -1)); void store.loadMonthData(); }
function nextMonth(): void { store.setMonth(shiftMonth(store.month, 1)); void store.loadMonthData(); }

function setAllocation(categoryId: string, text: string): void {
  const mins = parseAmountInput(text);
  allocations.value = { ...allocations.value, [categoryId]: mins ?? 0 };
}

function doTransfer(): void {
  transferError.value = null;
  const amount = parseAmountInput(transferAmountText.value);
  if (!transferSource.value || !transferTarget.value) { transferError.value = 'Choisissez une enveloppe source et une enveloppe cible.'; return; }
  if (transferSource.value === transferTarget.value) { transferError.value = 'Source et cible doivent être différentes.'; return; }
  if (amount === null || amount <= 0) { transferError.value = 'Montant du déplacement invalide.'; return; }
  allocations.value = applyTransfer(allocations.value, transferSource.value, transferTarget.value, amount);
  transferAmountText.value = '';
}

async function save(): Promise<void> {
  const entries = Object.entries(allocations.value).map(([category_id, allocated_mins]) => ({ category_id, allocated_mins }));
  try {
    await store.saveAllocations(store.month, entries);
  } catch (e) {
    transferError.value = e instanceof Error ? e.message : String(e);
  }
}
</script>

<template>
  <section>
    <div class="month-nav">
      <button class="secondary" aria-label="Mois précédent" @click="previousMonth">‹</button>
      <h1>Budget — {{ monthLabel(store.month) }}</h1>
      <button class="secondary" aria-label="Mois suivant" @click="nextMonth">›</button>
    </div>

    <div v-if="store.error" class="alert error" role="alert">{{ store.error }}</div>
    <div v-if="store.info" class="alert info" role="status">{{ store.info }}</div>

    <div class="card">
      <p>
        Ready to Assign :
        <strong :class="{ negative: rta < 0 }">{{ formatMins(rta) }}</strong>
        <span v-if="rta < 0" class="alert warn" style="display:inline-block; margin-left:8px">⚠️ alloué &gt; revenus</span>
      </p>
    </div>

    <div v-for="g in store.budget?.groups ?? []" :key="g.group_id" class="card">
      <h2>{{ g.name }}</h2>
      <table>
        <thead>
          <tr>
            <th>Enveloppe</th>
            <th class="num">Alloué</th>
            <th class="num">Dépensé</th>
            <th class="num">Restant</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="c in g.categories" :key="c.category_id">
            <td>
              {{ c.name }}
              <span v-if="c.deleted" class="badge">supprimée</span>
            </td>
            <td class="num">
              <input
                class="num"
                type="text"
                inputmode="decimal"
                style="width: 110px"
                :value="formatMins(allocations[c.category_id] ?? 0).replace(' €', '')"
                @input="setAllocation(c.category_id, ($event.target as HTMLInputElement).value)"
                :aria-label="`Allocation de ${c.name}`"
              />
            </td>
            <td class="num">{{ formatMins(c.spent_mins) }}</td>
            <td class="num" :class="{ negative: c.remaining_mins < 0 }">{{ formatMins(c.remaining_mins) }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card">
      <h2>Déplacer de l'argent entre enveloppes</h2>
      <div v-if="transferError" class="alert error" role="alert">{{ transferError }}</div>
      <div class="form-row">
        <div>
          <label for="tr-source">De</label>
          <select id="tr-source" v-model="transferSource">
            <option value="" disabled>— enveloppe —</option>
            <option v-for="o in activeCategoryOptions" :key="o.id" :value="o.id">{{ o.label }}</option>
          </select>
        </div>
        <div>
          <label for="tr-target">Vers</label>
          <select id="tr-target" v-model="transferTarget">
            <option value="" disabled>— enveloppe —</option>
            <option v-for="o in activeCategoryOptions.filter((o) => o.id !== transferSource)" :key="o.id" :value="o.id">{{ o.label }}</option>
          </select>
        </div>
        <div>
          <label for="tr-amount">Montant (€)</label>
          <input id="tr-amount" class="num" type="text" inputmode="decimal" v-model="transferAmountText" placeholder="10,00" />
        </div>
        <div>
          <button type="button" @click="doTransfer">Transférer</button>
        </div>
      </div>
      <p class="muted">
        Total local alloué : {{ formatMins(localTotal) }} — le déplacement préserve le total ;
        cliquez sur « Enregistrer » pour persister.
      </p>
      <p>
        <button type="button" @click="save">Enregistrer les allocations</button>
      </p>
    </div>
  </section>
</template>