<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { api } from '../api/client.js';
import IconAction from '../components/IconAction.vue';
import { formatMins, parseAmountInput, totalAllocated, type Allocations } from '../utils/money.js';
import { shiftMonth, monthLabel, shortMonthLabel } from '../utils/dates.js';
import type { MonthBudget } from '../api/types.js';

/** Fenêtre glissante : 13 mois consécutifs (FR-6). */
const WINDOW_MONTHS = 13;

const store = useBudgetStore();

/** CR-1 : le mois courant est la première colonne (à gauche) ; les 12 mois suivants à droite. */
const windowStart = ref<string>(store.month);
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

// --- saisie des montants Budgetisé (UX-1 : ne jamais écraser la frappe en cours) ---

/** Texte brut en cours de frappe par input (clé `${mois}|${categoryId}`), tant que l'input a le focus. */
const typingText = ref<Record<string, string>>({});
const typingKey = ref<string | null>(null);

function inputKey(m: string, categoryId: string): string {
  return `${m}|${categoryId}`;
}

/** Valeur affichée : texte brut tant que l'utilisateur frappe, montant formaté sinon. */
function displayValue(m: string, categoryId: string): string {
  const key = inputKey(m, categoryId);
  if (typingKey.value === key) return typingText.value[key] ?? '';
  return formatMins(allocationsOf(m)[categoryId] ?? 0).replace(' €', '');
}

function onBudgetInput(m: string, categoryId: string, text: string): void {
  typingKey.value = inputKey(m, categoryId);
  typingText.value = { ...typingText.value, [inputKey(m, categoryId)]: text };
  setBudgeted(m, categoryId, text);
}

function onBudgetBlur(m: string, categoryId: string): void {
  const next = { ...typingText.value };
  delete next[inputKey(m, categoryId)];
  typingText.value = next;
  typingKey.value = null;
  // CR-2 FR-8 : sauvegarde automatique à la perte de focus, sans bouton « Enregistrer ».
  if (isDirty(m)) void persistMonth(m);
}

/** Persiste le buffer complet d'un mois (PUT allocations) — CR-2 FR-8. */
async function persistMonth(m: string): Promise<void> {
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

// --- reprise du mois précédent (CR-2 FR-4) : confirmation par boîte de dialogue ---

const carryTarget = ref<string | null>(null);
const carrySum = ref(0);
const carryDialogRef = ref<HTMLElement | null>(null);

watch(carryTarget, (v) => {
  if (v) void nextTick(() => carryDialogRef.value?.querySelector<HTMLButtonElement>('button')?.focus());
});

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
  budgets.value = { ...budgets.value, [prev]: prevBudget };
  const prevAlloc = bufferFromBudget(prevBudget);
  if (totalAllocated(prevAlloc) === 0) {
    store.info = 'Aucune allocation le mois précédent';
    return;
  }
  carrySum.value = totalAllocated(prevAlloc);
  carryTarget.value = m;
}

function cancelCarry(): void {
  carryTarget.value = null;
}

async function confirmCarry(): Promise<void> {
  const m = carryTarget.value;
  if (!m) return;
  carryTarget.value = null;
  const prev = shiftMonth(m, -1);
  const prevAlloc = budgets.value[prev] ? bufferFromBudget(budgets.value[prev]!) : {};
  const filled: Allocations = {};
  for (const c of store.activeCategories) filled[c.id] = prevAlloc[c.id] ?? 0;
  setBuffer(m, filled);
  await persistMonth(m);
  store.info = `Budget de ${shortMonthLabel(prev)} repris dans ${shortMonthLabel(m)} et enregistré`;
}

onMounted(() => {
  void store.init();
  void loadWindow();
});
</script>

<template>
  <section class="budget-view">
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
                class="icon-btn carry"
                :aria-label="`Reprendre le budget de ${shortMonthLabel(m)}`"
                :title="`Reprendre le budget de ${shortMonthLabel(m)}`"
                @click="carryOver(m)"
              ><IconAction name="carry" /></button>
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
                    :value="displayValue(m, c.category_id)"
                    @input="onBudgetInput(m, c.category_id, ($event.target as HTMLInputElement).value)"
                    @blur="onBudgetBlur(m, c.category_id)"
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

    <div
      v-if="carryTarget"
      ref="carryDialogRef"
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Reprendre les allocations du mois précédent"
      @keydown.esc="cancelCarry"
    >
      <div class="modal">
        <h2>Reprendre les allocations ?</h2>
        <p>
          Remplacer les allocations de <strong>{{ shortMonthLabel(carryTarget) }}</strong> par celles de
          <strong>{{ shortMonthLabel(shiftMonth(carryTarget, -1)) }}</strong> (Σ {{ formatMins(carrySum) }}) ?
        </p>
        <div class="modal-actions">
          <button type="button" @click="confirmCarry">Confirmer</button>
          <button type="button" class="secondary" @click="cancelCarry">Annuler</button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* CR-1 : la vue remplit la hauteur restante ; la grille défile en interne (deux axes). */
.budget-view { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.grid-scroll { flex: 1; min-height: 0; overflow: auto; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }
/* CR-1 : Solde (et Dépenses) sur une seule ligne — montant + symbole € sans retour à la ligne. */
.ynab-grid td.num,
.ynab-grid th.num { white-space: nowrap; }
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
.carry { margin-left: 6px; }
/* CR-2 FR-13 : passe design « feuille de calcul » */
.ynab-grid td.num,
.ynab-grid th.num { font-variant-numeric: tabular-nums; }
.ynab-grid tbody tr td:nth-child(3n+2) { border-left: 1px solid var(--border); }
.ynab-grid tr.group-row td,
.ynab-grid tr.group-row td.sticky-col { background: var(--bg); }
.ynab-grid tbody tr:not(.group-row):hover td,
.ynab-grid tbody tr:not(.group-row):hover td.sticky-col { background: #eef4f0; }
.ynab-grid td.num input.num { border-color: transparent; background: transparent; width: 100%; }
.ynab-grid td.num input.num:hover { border-color: var(--border); }
.ynab-grid td.num input.num:focus { border-color: var(--accent); background: var(--card); outline: none; }
.ynab-grid thead tr:first-child th { position: sticky; top: 0; z-index: 3; background: var(--card); }
/* CR-3 FR-14 : bandeau orange (famille « budget » de l'affiche) sur la ligne des sous-en-têtes. */
.ynab-grid thead tr:nth-child(2) th { background: var(--orange); color: #fff; }
.ynab-grid thead tr:first-child th.focused-month { background: #1668b3; }
.rta { font-size: 0.75rem; font-weight: 400; color: var(--muted); }
.rta.negative { color: var(--danger); font-weight: 700; }
.focused-month .rta { color: #dfe9f5; }
.focused-month .rta.negative { color: #ffd7d2; }
</style>