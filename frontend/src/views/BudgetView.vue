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

// --- U4 : barre d'onglets de mois + cellule d'année (chrome YNAB4) ---

const yearOfWindow = computed(() => Number(windowStart.value.slice(0, 4)));
const yearMonths = computed(() =>
  Array.from({ length: 12 }, (_, i) => `${yearOfWindow.value}-${String(i + 1).padStart(2, '0')}`),
);
function changeYear(delta: number): void {
  windowStart.value = `${yearOfWindow.value + delta}-${windowStart.value.slice(5)}`;
  focusedMonth.value = windowStart.value;
  void loadWindow();
}
function selectMonthTab(m: string): void {
  if (!months.value.includes(m)) windowStart.value = m;
  focusedMonth.value = m;
  void loadWindow();
}

function focusMonth(m: string): void {
  focusedMonth.value = m;
}

// --- CR-5 FR-16 : recherche, tri, repli de groupe, édition inline des labels, modale d'ajout ---

/** Recherche d'enveloppe par label (A1 : filtrage client ; un groupe reste visible si ≥ 1 enveloppe correspond). */
const search = ref('');
/** 0 = ordre du plan ; 1 = A→Z ; 2 = Z→A (A3 : glyphe de tri de l'en-tête ENVELOPPES). */
const sortMode = ref<0 | 1 | 2>(0);
/** Groupes repliés (A2 : chevron des lignes de groupe). */
const collapsed = ref<Record<string, boolean>>({});

const editingCat = ref<{ id: string; text: string } | null>(null);
const editingGroup = ref<{ id: string; text: string } | null>(null);

/** Lignes affichées (recherche + tri), dérivées du mois ciblé. */
const rows = computed(() => {
  const q = search.value.trim().toLowerCase();
  const src = budgets.value[focusedMonth.value]?.groups ?? [];
  return src
    .map((g) => {
      let cats = g.categories;
      if (q) cats = cats.filter((c) => c.name.toLowerCase().includes(q));
      if (sortMode.value !== 0) {
        cats = [...cats].sort((a, b) =>
          sortMode.value === 1 ? a.name.localeCompare(b.name, 'fr') : b.name.localeCompare(a.name, 'fr'),
        );
      }
      return { group: g, cats };
    })
    .filter((r) => !q || r.cats.length > 0);
});

function toggleSort(): void {
  sortMode.value = ((sortMode.value + 1) % 3) as 0 | 1 | 2;
}

function toggleGroup(groupId: string): void {
  collapsed.value = { ...collapsed.value, [groupId]: !collapsed.value[groupId] };
}

/** Édition inline d'un label (enveloppe ou groupe) — même motif qu'AccountsView (CR-4). */
function startEditCat(id: string, name: string): void {
  editingCat.value = { id, text: name };
}
function startEditGroup(id: string, name: string): void {
  editingGroup.value = { id, text: name };
}
async function confirmEditCat(): Promise<void> {
  const e = editingCat.value;
  editingCat.value = null;
  if (!e || !e.text.trim()) return;
  try {
    await store.renameCategory(e.id, e.text.trim());
  } catch (err) {
    store.error = err instanceof Error ? err.message : String(err);
  }
}
async function confirmEditGroup(): Promise<void> {
  const e = editingGroup.value;
  editingGroup.value = null;
  if (!e || !e.text.trim()) return;
  try {
    await store.renameGroup(e.id, e.text.trim());
  } catch (err) {
    store.error = err instanceof Error ? err.message : String(err);
  }
}

/** Valeur d'affichage d'un montant de colonne (pastille Solde / zéro atténué, design de référence). */
function amountClass(v: number): Record<string, boolean> {
  return { zero: v === 0 };
}
function balanceClass(v: number): Record<string, boolean> {
  return { zero: v === 0, 'pill-pos': v > 0, 'pill-neg': v < 0 };
}

// --- modale « Ajouter une enveloppe » (CR-5 : groupe existant ou nouveau groupe + enveloppe) ---

const NEW_GROUP = '__new__';
const addOpen = ref(false);
const addGroupId = ref('');
const addNewGroupName = ref('');
const addCatName = ref('');
const addError = ref<string | null>(null);
const addDialogRef = ref<HTMLElement | null>(null);

watch(addOpen, (v) => {
  if (v) void nextTick(() => addDialogRef.value?.querySelector<HTMLInputElement>('input, select')?.focus());
});

function openAdd(): void {
  addGroupId.value = store.groups[0]?.id ?? NEW_GROUP;
  addNewGroupName.value = '';
  addCatName.value = '';
  addError.value = null;
  addOpen.value = true;
}

async function confirmAdd(): Promise<void> {
  if (!addCatName.value.trim()) {
    addError.value = 'Saisissez un nom d\'enveloppe.';
    return;
  }
  try {
    let gid = addGroupId.value;
    if (gid === NEW_GROUP) {
      if (!addNewGroupName.value.trim()) {
        addError.value = 'Saisissez un nom de groupe.';
        return;
      }
      await store.createGroup(addNewGroupName.value.trim());
      const g = store.groups.find((x) => x.name === addNewGroupName.value.trim());
      if (!g) throw new Error('Groupe introuvable après création');
      gid = g.id;
    }
    await store.createCategory(gid, addCatName.value.trim());
    addOpen.value = false;
    void loadWindow(); // la nouvelle enveloppe apparaît dans la grille
  } catch (err) {
    store.error = err instanceof Error ? err.message : String(err);
  }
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

function setBudgeted(m: string, next: Allocations): void {
  setBuffer(m, next);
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
  setBudgeted(m, { ...allocationsOf(m), [categoryId]: parseAmountInput(text) ?? 0 });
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
    <div class="budget-toolbar">
      <div class="month-nav">
        <button class="secondary" aria-label="Mois précédent" @click="slide(-1)">‹</button>
        <h1>Budget — {{ monthLabel(months[0]!) }} → {{ monthLabel(months[12]!) }}</h1>
        <button class="secondary" aria-label="Mois suivant" @click="slide(1)">›</button>
      </div>
      <div class="toolbar-controls">
        <input type="search" v-model="search" placeholder="Rechercher…" aria-label="Rechercher une enveloppe" />
        <button type="button" @click="openAdd">+ Ajouter une enveloppe</button>
      </div>
    </div>

    <div class="month-tabs" role="tablist" aria-label="Mois de l'année">
      <button class="year-arrow" aria-label="Année précédente" @click="changeYear(-1)">◀</button>
      <span class="year-cell">{{ yearOfWindow }}</span>
      <button
        v-for="m in yearMonths"
        :key="m"
        class="month-tab"
        :class="{ active: focusedMonth === m }"
        :aria-label="`Cibler ${shortMonthLabel(m)}`"
        @click="selectMonthTab(m)"
      >{{ shortMonthLabel(m).split(' ')[0] }}</button>
      <button class="year-arrow" aria-label="Année suivante" @click="changeYear(1)">▶</button>
    </div>

    <div v-if="store.error" class="alert error" role="alert">{{ store.error }}</div>
    <div v-if="store.info" class="alert info" role="status">{{ store.info }}</div>

    <div class="grid-scroll">
      <table class="ynab-grid">
        <thead>
          <tr>
            <th class="sticky-col">
              Enveloppes
              <button
                type="button"
                class="icon-btn"
                :aria-label="`Trier les enveloppes (ordre actuel : ${sortMode === 0 ? 'plan' : sortMode === 1 ? 'A→Z' : 'Z→A'})`"
                :title="`Trier les enveloppes (${sortMode === 0 ? 'A→Z' : sortMode === 1 ? 'Z→A' : 'plan'})`"
                @click="toggleSort"
              ><IconAction name="sort" /></button>
            </th>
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
          <template v-for="r in rows" :key="r.group.group_id">
            <tr class="group-row">
              <td class="sticky-col">
                <button
                  type="button"
                  class="icon-btn chevron-btn"
                  :class="{ collapsed: collapsed[r.group.group_id] }"
                  :aria-label="collapsed[r.group.group_id] ? `Déplier le groupe ${r.group.name}` : `Replier le groupe ${r.group.name}`"
                  @click="toggleGroup(r.group.group_id)"
                ><IconAction name="chevron" /></button>
                <template v-if="editingGroup?.id === r.group.group_id">
                  <input type="text" v-model="editingGroup.text" @keyup.enter="confirmEditGroup" @keyup.esc="editingGroup = null" aria-label="Nouveau nom du groupe" />
                  <button type="button" class="icon-btn" aria-label="Valider le nouveau nom" title="Valider le nouveau nom" @click="confirmEditGroup"><IconAction name="check" /></button>
                </template>
                <button v-else type="button" class="label-link" @click="startEditGroup(r.group.group_id, r.group.name)">{{ r.group.name }}</button>
              </td>
              <template v-for="m in months" :key="`g-${r.group.group_id}-${m}`">
                <td class="num" :class="[amountClass(groupTotalsOf(r.group.group_id, m).budgeted), { 'focused-col': m === focusedMonth }]"><strong>{{ formatMins(groupTotalsOf(r.group.group_id, m).budgeted) }}</strong></td>
                <td class="num" :class="[amountClass(groupTotalsOf(r.group.group_id, m).spent), { 'focused-col': m === focusedMonth }]"><strong>{{ formatMins(-groupTotalsOf(r.group.group_id, m).spent) }}</strong></td>
                <td class="num" :class="[balanceClass(groupTotalsOf(r.group.group_id, m).balance), { 'focused-col': m === focusedMonth }]"><strong>{{ formatMins(groupTotalsOf(r.group.group_id, m).balance) }}</strong></td>
              </template>
            </tr>
            <template v-if="!collapsed[r.group.group_id]">
              <tr v-for="c in r.cats" :key="`${r.group.group_id}-${c.category_id}`">
                <td class="sticky-col">
                  <template v-if="editingCat?.id === c.category_id">
                    <input type="text" v-model="editingCat.text" @keyup.enter="confirmEditCat" @keyup.esc="editingCat = null" :aria-label="`Nouveau nom pour ${c.name}`" />
                    <button type="button" class="icon-btn" aria-label="Valider le nouveau nom" title="Valider le nouveau nom" @click="confirmEditCat"><IconAction name="check" /></button>
                  </template>
                  <button v-else type="button" class="label-link" @click="startEditCat(c.category_id, c.name)">
                    {{ c.name }}
                    <span v-if="c.deleted" class="badge">supprimée</span>
                  </button>
                </td>
                <template v-for="m in months" :key="`${r.group.group_id}-${c.category_id}-${m}`">
                  <td class="num" :class="[amountClass(allocationsOf(m)[c.category_id] ?? 0), { 'focused-col': m === focusedMonth }]">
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
                  <td class="num" :class="[amountClass(catIndex[m]![c.category_id]?.spent_mins ?? 0), { 'focused-col': m === focusedMonth }]">{{ formatMins(-(catIndex[m]![c.category_id]?.spent_mins ?? 0)) }}</td>
                  <td class="num" :class="[balanceClass(catIndex[m]![c.category_id]?.balance_mins ?? 0), { 'focused-col': m === focusedMonth }]">
                    {{ formatMins(catIndex[m]![c.category_id]?.balance_mins ?? 0) }}
                  </td>
                </template>
              </tr>
            </template>
          </template>
        </tbody>
        <tfoot>
          <tr class="totals-row">
            <th class="sticky-col">TOTAL</th>
            <template v-for="m in months" :key="`f-${m}`">
              <th class="num">{{ formatMins(budgetedTotalOf(m)) }}</th>
              <th class="num">{{ formatMins(-spentTotalOf(m)) }}</th>
              <th class="num">{{ formatMins(balanceTotalOf(m)) }}</th>
            </template>
          </tr>
        </tfoot>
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

    <div
      v-if="addOpen"
      ref="addDialogRef"
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Ajouter une enveloppe"
      @keydown.esc="addOpen = false"
    >
      <form class="modal" @submit.prevent="confirmAdd">
        <h2>Ajouter une enveloppe</h2>
        <div>
          <label for="add-group">Groupe</label>
          <select id="add-group" v-model="addGroupId">
            <option v-for="g in store.groups" :key="g.id" :value="g.id">{{ g.name }}</option>
            <option :value="NEW_GROUP">Nouveau groupe…</option>
          </select>
        </div>
        <div v-if="addGroupId === NEW_GROUP">
          <label for="add-group-name">Nom du nouveau groupe</label>
          <input id="add-group-name" type="text" v-model="addNewGroupName" placeholder="Ex. Vie courante" />
        </div>
        <div>
          <label for="add-cat-name">Nom de l'enveloppe</label>
          <input id="add-cat-name" type="text" v-model="addCatName" placeholder="Ex. Courses" required />
        </div>
        <p v-if="addError" class="alert error" role="alert">{{ addError }}</p>
        <div class="modal-actions">
          <button type="submit">Ajouter</button>
          <button type="button" class="secondary" @click="addOpen = false">Annuler</button>
        </div>
      </form>
    </div>
  </section>
</template>

<style scoped>
/* CR-1 : la vue remplit la hauteur restante ; la grille défile en interne (deux axes). */
.budget-view { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.budget-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 12px; }
/* U4 : barre d'onglets de mois (chrome YNAB4) — cellule d'année + 12 onglets, actif bleu. */
.month-tabs { display: flex; align-items: stretch; gap: 2px; margin-bottom: 12px; overflow-x: auto; }
.year-cell {
  display: inline-flex; align-items: center; padding: 6px 14px; font-weight: 700;
  background: #24313a; color: #fff; border-radius: 6px 0 0 6px;
}
.year-arrow { background: #24313a; color: #cfe0ea; border-radius: 0; padding: 6px 8px; font-size: 0.7rem; }
.year-arrow:hover { background: #33454f; }
.month-tab {
  background: #3c4a54; color: #dce8ef; border-radius: 0; padding: 6px 12px; font-size: 0.85rem;
  text-transform: capitalize;
}
.month-tab:hover { background: #4a5a66; }
.month-tab.active { background: var(--blue); color: #fff; font-weight: 700; }
.toolbar-controls { display: flex; align-items: center; gap: 8px; }
.toolbar-controls input[type="search"] { width: 220px; }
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
/* CR-5 : mois ciblé = contour bleu + teinte pâle de la colonne (design de référence). */
.ynab-grid th.focused-month { background: #eaf1fb; color: var(--blue); text-transform: none; outline: 2px solid var(--blue); outline-offset: -2px; }
.ynab-grid .focused-col { background: #f3f7fd; }
.ynab-grid thead th { vertical-align: top; }
.ynab-grid thead input.num { width: 90px; }
.month-label { background: transparent; color: inherit; padding: 0; font-weight: 700; text-transform: none; }
.month-label.focused-month { color: var(--blue); }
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
.ynab-grid thead tr:first-child th { position: sticky; top: 0; z-index: 3; background: #24313a; color: #fff; }
.ynab-grid thead tr:first-child th .month-label { color: #fff; }
.ynab-grid thead tr:first-child th .rta { color: #cfe0ea; }
.ynab-grid thead tr:first-child th.focused-month { background: var(--blue); }
.ynab-grid thead tr:first-child th.focused-month { background: #eaf1fb; }
.rta { font-size: 0.75rem; font-weight: 400; color: var(--muted); }
.rta.negative { color: var(--danger); font-weight: 700; }
.focused-month .rta { color: var(--blue); }
.focused-month .rta.negative { color: var(--danger); }
/* CR-5 FR-16 : pastilles de solde, zéros atténués, ligne TOTAL, chevron, labels cliquables. */
.ynab-grid td.num.zero { color: var(--muted); }
.ynab-grid td.num.pill-pos { background: var(--green-tint); color: var(--green); }
.ynab-grid td.num.pill-neg { background: #fdecea; color: var(--danger); }
tfoot .totals-row th { border-top: 2px solid var(--border); background: var(--bg); }
.chevron-btn svg { transition: transform 0.12s ease; }
.chevron-btn.collapsed svg { transform: rotate(-90deg); }
.label-link { background: none; border: 0; padding: 0; color: inherit; font: inherit; cursor: text; text-align: left; }
.label-link:hover { color: var(--accent); }
</style>