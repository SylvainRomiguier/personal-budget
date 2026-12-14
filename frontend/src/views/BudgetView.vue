<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { api } from '../api/client.js';
import { formatMins, parseAmountInput } from '../utils/money.js';
import { shiftMonth, monthLabel, shortMonthLabel } from '../utils/dates.js';
import { applyTransfer, totalAllocated, type Allocations } from '../utils/transfer.js';
import type { MonthBudget } from '../api/types.js';

/** Fenêtre glissante : 13 mois consécutifs (FR-6). */
const WINDOW_MONTHS = 13;

const store = useBudgetStore();

const windowStart = ref<string>(shiftMonth(store.month, -(WINDOW_MONTHS - 1)));
const focusedMonth = ref<string>(store.month);
/** Budget serveur par mois affiché (GET /api/budget/:month). */
const budgets = ref<Record<string, MonthBudget>>({});
/** Éditions locales par mois (pas de persistance avant « Enregistrer »). */
const buffers = ref<Record<string, Allocations>>({});

const months = computed(() =>
  Array.from({ length: WINDOW_MONTHS }, (_, i) => shiftMonth(windowStart.value, i)),
);

function allocationsOf(m: string): Allocations {
  return buffers.value[m] ?? {};
}

function setBuffer(m: string, next: Allocations): void {
  buffers.value = { ...buffers.value, [m]: next };
}

function bufferFromBudget(b: MonthBudget): Allocations {
  const next: Allocations = {};
  for (const g of b.groups) for (const c of g.categories) next[c.category_id] = c.allocated_mins;
  return next;
}

function serverAllocatedOf(m: string): Allocations {
  const b = budgets.value[m];
  if (!b) return {};
  const next: Allocations = {};
  for (const g of b.groups) for (const c of g.categories) next[c.category_id] = c.allocated_mins;
  return next;
}

/** Index categoryId → vue serveur, par mois affiché. */
const catIndex = computed(() => {
  const idx: Record<string, Record<string, { spent_mins: number; balance_mins: number; deleted: boolean }>> = {};
  for (const m of months.value) {
    const map: Record<string, { spent_mins: number; balance_mins: number; deleted: boolean }> = {};
    const b = budgets.value[m];
    if (b) for (const g of b.groups) for (const c of g.categories) map[c.category_id] = c;
    idx[m] = map;
  }
  return idx;
});

async function loadWindow(): Promise<void> {
  try {
    const keys = months.value;
    const results = await Promise.all(keys.map((m) => api.getBudget(m)));
    const nextBudgets: Record<string, MonthBudget> = {};
    const nextBuffers: Record<string, Allocations> = {};
    keys.forEach((m, i) => {
      nextBudgets[m] = results[i]!;
      nextBuffers[m] = bufferFromBudget(results[i]!);
    });
    budgets.value = nextBudgets;
    buffers.value = nextBuffers;
    store.error = null;
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

async function reloadMonth(m: string): Promise<void> {
  const b = await api.getBudget(m);
  budgets.value = { ...budgets.value, [m]: b };
  buffers.value = { ...buffers.value, [m]: bufferFromBudget(b) };
}

function slide(delta: number): void {
  windowStart.value = shiftMonth(windowStart.value, delta);
  void loadWindow();
}

function focusMonth(m: string): void {
  focusedMonth.value = m;
}

// --- totaux d'en-tête / lignes de groupe ---

function rtaOf(m: string): number {
  return budgets.value[m]?.totals.ready_to_assign_mins ?? 0;
}

function budgetedTotalOf(m: string): number {
  return totalAllocated(allocationsOf(m));
}

function spentTotalOf(m: string): number {
  const b = budgets.value[m];
  if (!b) return 0;
  return b.groups.reduce((sum, g) => sum + g.categories.reduce((s, c) => s + c.spent_mins, 0), 0);
}

function balanceTotalOf(m: string): number {
  const b = budgets.value[m];
  if (!b) return 0;
  return b.groups.reduce((sum, g) => sum + g.categories.reduce((s, c) => s + c.balance_mins, 0), 0);
}

function groupTotalsOf(groupId: string, m: string): { budgeted: number; spent: number; balance: number } {
  const b = budgets.value[m];
  const group = b?.groups.find((g) => g.group_id === groupId);
  let budgeted = 0;
  let spent = 0;
  let balance = 0;
  const alloc = allocationsOf(m);
  for (const c of group?.categories ?? []) {
    budgeted += alloc[c.category_id] ?? 0;
    spent += c.spent_mins;
    balance += c.balance_mins;
  }
  return { budgeted, spent, balance };
}

function isDirty(m: string): boolean {
  const local = allocationsOf(m);
  const server = serverAllocatedOf(m);
  const ids = new Set([...Object.keys(local), ...Object.keys(server)]);
  for (const id of ids) {
    if ((local[id] ?? 0) !== (server[id] ?? 0)) return true;
  }
  return false;
}

// --- actions par mois ---

function setBudgeted(m: string, categoryId: string, text: string): void {
  const mins = parseAmountInput(text);
  setBuffer(m, { ...allocationsOf(m), [categoryId]: mins ?? 0 });
}

/** Reprend le budget du mois précédent (FR-4) — préremplit le buffer local, sans persister. */
async function carryOver(m: string): Promise<void> {
  const prev = shiftMonth(m, -1);
  let prevBudget = budgets.value[prev];
  if (!prevBudget) {
    try {
      prevBudget = await api.getBudget(prev);
    } catch (e) {
      store.error = e instanceof Error ? e.message : String(e);
      return;
    }
  }
  if (!prevBudget) return;
  const prevAlloc = bufferFromBudget(prevBudget);
  if (totalAllocated(prevAlloc) === 0) {
    store.info = 'Aucune allocation le mois précédent';
    return;
  }
  const filled: Allocations = {};
  for (const c of store.activeCategories) filled[c.id] = prevAlloc[c.id] ?? 0;
  setBuffer(m, filled);
  store.info = `Budget de ${shortMonthLabel(prev)} repris dans ${shortMonthLabel(m)} — « Enregistrer » pour persister`;
}

async function saveMonth(m: string): Promise<void> {
  const entries = Object.entries(allocationsOf(m)).map(([category_id, allocated_mins]) => ({
    category_id,
    allocated_mins,
  }));
  try {
    await store.saveAllocations(m, entries);
    await reloadMonth(m);
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

// --- formulaire de déplacement entre enveloppes (mois ciblé) ---

const activeCategoryOptions = computed(() =>
  store.groups.flatMap((g) =>
    store.activeCategories.filter((c) => c.group_id === g.id).map((c) => ({ id: c.id, label: `${g.name} › ${c.name}` })),
  ),
);

const transferSource = ref('');
const transferTarget = ref('');
const transferAmountText = ref('');
const transferError = ref<string | null>(null);

function doTransfer(): void {
  transferError.value = null;
  const amount = parseAmountInput(transferAmountText.value);
  if (!transferSource.value || !transferTarget.value) { transferError.value = 'Choisissez une enveloppe source et une enveloppe cible.'; return; }
  if (transferSource.value === transferTarget.value) { transferError.value = 'Source et cible doivent être différentes.'; return; }
  if (amount === null || amount <= 0) { transferError.value = 'Montant du déplacement invalide.'; return; }
  setBuffer(focusedMonth.value, applyTransfer(allocationsOf(focusedMonth.value), transferSource.value, transferTarget.value, amount));
  transferAmountText.value = '';
}

onMounted(() => {
  void store.init();
  void loadWindow();
});
</script>

<template>
  <section>
    <div class="month-nav">
      <button class="secondary" aria-label="Mois précédent" @click="slide(-1)">‹</button>
      <h1>Budget — {{ monthLabel(months[0]!) }} → {{ monthLabel(months[12]!) }}</h1>
      <button class="secondary" aria-label="Mois suivant" @click="slide(1)">›</button>
    </div>

    <div v-if="store.error" class="alert error" role="alert">{{ store.error }}</div>
    <div v-if="store.info" class="alert info" role="status">{{ store.info }}</div>

    <div class="grid-scroll">
      <table class="ynab-grid">
        <thead>
          <tr>
            <th class="sticky-col">Enveloppes</th>
            <th
              v-for="m in months"
              :key="`h-${m}`"
              colspan="3"
              :class="{ 'focused-month': m === focusedMonth }"
            >
              <button
                class="month-label"
                :class="{ 'focused-month': m === focusedMonth }"
                :aria-label="`Cibler le mois ${shortMonthLabel(m)}`"
                @click="focusMonth(m)"
              >{{ shortMonthLabel(m) }}</button>
              <button
                class="secondary carry"
                :aria-label="`Reprendre le budget de ${shortMonthLabel(m)}`"
                @click="carryOver(m)"
              >Mois préc.</button>
              <button v-if="isDirty(m)" :aria-label="`Enregistrer ${shortMonthLabel(m)}`" @click="saveMonth(m)">Enregistrer</button>
              <div class="rta" :class="{ negative: rtaOf(m) < 0 }">RTA : {{ formatMins(rtaOf(m)) }}</div>
            </th>
          </tr>
          <tr>
            <th class="sticky-col"></th>
            <template v-for="m in months" :key="`c-${m}`">
              <th class="num">Budgetisé</th>
              <th class="num">Dépenses</th>
              <th class="num">Solde</th>
            </template>
          </tr>
          <tr class="totals-row">
            <th class="sticky-col"></th>
            <template v-for="m in months" :key="`t-${m}`">
              <th class="num">{{ formatMins(budgetedTotalOf(m)) }}</th>
              <th class="num">{{ formatMins(-spentTotalOf(m)) }}</th>
              <th class="num">{{ formatMins(balanceTotalOf(m)) }}</th>
            </template>
          </tr>
        </thead>
        <tbody>
          <template v-for="g in budgets[focusedMonth]?.groups ?? []" :key="g.group_id">
            <tr class="group-row">
              <td class="sticky-col"><strong>{{ g.name }}</strong></td>
              <template v-for="m in months" :key="`g-${g.group_id}-${m}`">
                <td class="num"><strong>{{ formatMins(groupTotalsOf(g.group_id, m).budgeted) }}</strong></td>
                <td class="num"><strong>{{ formatMins(-groupTotalsOf(g.group_id, m).spent) }}</strong></td>
                <td class="num"><strong>{{ formatMins(groupTotalsOf(g.group_id, m).balance) }}</strong></td>
              </template>
            </tr>
            <tr v-for="c in g.categories" :key="`${g.group_id}-${c.category_id}`">
              <td class="sticky-col">
                {{ c.name }}
                <span v-if="c.deleted" class="badge">supprimée</span>
              </td>
              <template v-for="m in months" :key="`${g.group_id}-${c.category_id}-${m}`">
                <td class="num">
                  <input
                    class="num"
                    type="text"
                    inputmode="decimal"
                    :aria-label="`Allocation de ${c.name} (${shortMonthLabel(m)})`"
                    :value="formatMins(allocationsOf(m)[c.category_id] ?? 0).replace(' €', '')"
                    @input="setBudgeted(m, c.category_id, ($event.target as HTMLInputElement).value)"
                  />
                </td>
                <td class="num">{{ formatMins(-(catIndex[m]![c.category_id]?.spent_mins ?? 0)) }}</td>
                <td class="num" :class="{ negative: (catIndex[m]![c.category_id]?.balance_mins ?? 0) < 0 }">
                  {{ formatMins(catIndex[m]![c.category_id]?.balance_mins ?? 0) }}
                </td>
              </template>
            </tr>
          </template>
        </tbody>
      </table>
    </div>

    <div class="card">
      <h2>Déplacer de l'argent entre enveloppes — {{ monthLabel(focusedMonth) }}</h2>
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
        Le déplacement préserve le total du mois ciblé ; cliquez sur « Enregistrer » de ce mois pour persister.
      </p>
    </div>
  </section>
</template>

<style scoped>
.grid-scroll { overflow-x: auto; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }
.ynab-grid { width: auto; min-width: 100%; }
.ynab-grid th.sticky-col,
.ynab-grid td.sticky-col {
  position: sticky; left: 0; background: var(--card); z-index: 2;
  border-right: 1px solid var(--border);
}
.ynab-grid th.focused-month { background: #1668b3; color: #fff; text-transform: none; }
.ynab-grid thead th { vertical-align: top; }
.ynab-grid thead input.num { width: 90px; }
.month-label { background: transparent; color: inherit; padding: 0; font-weight: 700; text-transform: none; }
.month-label.focused-month { color: #fff; }
.carry { margin-left: 6px; padding: 2px 8px; font-size: 0.75rem; }
.rta { font-size: 0.75rem; font-weight: 400; color: var(--muted); }
.rta.negative { color: var(--danger); font-weight: 700; }
.focused-month .rta { color: #dfe9f5; }
.focused-month .rta.negative { color: #ffd7d2; }
</style>