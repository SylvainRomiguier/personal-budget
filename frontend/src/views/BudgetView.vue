<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { api } from '../api/client.js';
import IconAction from '../components/IconAction.vue';
import AppModal from '../components/AppModal.vue';
import AppAlerts from '../components/AppAlerts.vue';
import { formatMins, formatMinsDash, parseAmountInput, totalAllocated, type Allocations } from '../utils/money.js';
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
    // Les deux mois précédant la fenêtre sont chargés aussi : la ligne d'en-tête
    // « … en [M−1] » de la première colonne affichée a besoin de M−1, et son terme
    // « Revenus de [M−1] » (= this(M−1) + next(M−2)) a besoin de M−2.
    const keys = [...months.value, shiftMonth(windowStart.value, -1), shiftMonth(windowStart.value, -2)];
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
  // Le mois ciblé doit rester dans la fenêtre : rows est dérivé de budgets[focusedMonth],
  // sinon la grille se vide dès que focusedMonth quitte la fenêtre.
  if (!months.value.includes(focusedMonth.value)) focusedMonth.value = windowStart.value;
  void loadWindow();
}

// --- U4 : barre d'onglets de mois + cellule d'année (chrome YNAB4) ---

const yearOfWindow = computed(() => Number(windowStart.value.slice(0, 4)));
const yearMonths = computed(() =>
  Array.from({ length: 12 }, (_, i) => `${yearOfWindow.value}-${String(i + 1).padStart(2, '0')}`),
);
function selectMonthTab(m: string): void {
  // Le mois cliqué devient toujours la première colonne (fenêtre de 13 mois à partir de lui).
  windowStart.value = m;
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

/**
 * Groupes JAMAIS affichés dans la colonne Enveloppes (décision utilisateur 2026-12-21) :
 * « Income » remonte dans l'en-tête de mois (« Revenus de … ») et « Uncategorized
 * Transactions » ne sert qu'à l'avertissement de transactions à catégoriser.
 */
const HIDDEN_GROUP_NAMES = new Set(['Income', 'Uncategorized Transactions']);
/** Groupe replié par défaut et placé en dernier. */
const HIDDEN_CATEGORY_GROUP = 'Hidden Categories';

function isCollapsedGroup(g: { group_id: string; name: string }): boolean {
  const v = collapsed.value[g.group_id];
  return v === undefined ? g.name === HIDDEN_CATEGORY_GROUP : v;
}

const editingCat = ref<{ id: string; text: string } | null>(null);
const editingGroup = ref<{ id: string; text: string } | null>(null);

/** Lignes affichées (recherche + tri), dérivées du mois ciblé. */
const rows = computed(() => {
  const q = search.value.trim().toLowerCase();
  const src = (budgets.value[focusedMonth.value]?.groups ?? []).filter(
    (g) => !HIDDEN_GROUP_NAMES.has(g.name),
  );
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
    .filter((r) => !q || r.cats.length > 0)
    // « Hidden Categories » toujours en dernier (décision utilisateur 2026-12-21).
    .sort((a, b) =>
      (a.group.name === HIDDEN_CATEGORY_GROUP ? 1 : 0) - (b.group.name === HIDDEN_CATEGORY_GROUP ? 1 : 0),
    );
});

/** Libellé d'enveloppe sans le préfixe de groupe (« Obligatoire:Eau » → « Eau »). */
function catDisplayName(name: string, groupName: string): string {
  const prefix = `${groupName}:`;
  return name.startsWith(prefix) ? name.slice(prefix.length) : name;
}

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

/**
 * Revenus « façon YNAB4 » du mois M — ligne « Revenus de … » de l'en-tête :
 * Σ(enveloppe « Available this month » de M) + Σ(enveloppe « Available next month »
 * de M−1) : c'est ainsi que YNAB4 déplace les revenus d'un mois à l'autre.
 */
function incomeOf(m: string): number {
  return (
    (budgets.value[m]?.income_this_mins ?? 0) +
    (budgets.value[shiftMonth(m, -1)]?.income_next_mins ?? 0)
  );
}

/**
 * « Sur-dépensé en … » de YNAB4 : somme des soldes (SOLDE) négatifs du mois m,
 * hors groupes masqués. N'est PAS la somme des dépassements mensuels
 * (spent > budgété) : YNAB4 affiche -0,00 là où cette somme serait non nulle
 * (vérifié sur l'export Budget YNAB4, oct 2016 → févr 2027).
 */
function overspentOf(m: string): number {
  const b = budgets.value[m];
  if (!b) return 0;
  let total = 0;
  for (const g of b.groups) {
    if (HIDDEN_GROUP_NAMES.has(g.name)) continue;
    for (const c of g.categories) {
      total += Math.max(0, -c.balance_mins);
    }
  }
  return total;
}

/** « Not budgeted / overbudgeted » d'un mois = revenus − Σ budgetisé (FR-18). */
function notBudgetedOf(m: string): number {
  return incomeOf(m) - budgetedTotalOf(m);
}

/**
 * Report cumulatif affiché en pied de chaque colonne de mois :
 * bottom(m) = bottom(m−1) + RTA(m), semé par le RTA du mois précédent la fenêtre.
 */
const carryBottoms = computed<Record<string, number>>(() => {
  const out: Record<string, number> = {};
  let acc = notBudgetedOf(shiftMonth(months.value[0]!, -1));
  for (const m of months.value) {
    acc += notBudgetedOf(m);
    out[m] = acc;
  }
  return out;
});

/** Transactions dépensières sans enveloppe (comptes du budget) du mois ciblé. */
const uncategorizedCount = computed(() => budgets.value[focusedMonth.value]?.uncategorized_count ?? 0);

function budgetedTotalOf(m: string): number {
  return totalAllocated(allocationsOf(m));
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

// --- saisie des montants Budgetisé (UX-1 : ne jamais écraser la frappe en cours ;
//     UX-B4 : Entrée déclenche la même validation que la perte de focus) ---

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
  // UX-B5 : zéro affiché « - » dans le corps de la grille ; le « € » est retiré (cellule d'entrée).
  return formatMinsDash(allocationsOf(m)[categoryId] ?? 0).replace(' €', '');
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
    // La colonne « Solde » chaîne (allocations − dépenses) depuis le début : toute
    // modification d'un mois décale les soldes des mois suivants affichés → les recharger.
    await Promise.all(months.value.filter((x) => x >= m).map(reloadMonth));
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

// --- reprise du mois précédent (CR-2 FR-4) : confirmation par boîte de dialogue ---

const carryTarget = ref<string | null>(null);
const carrySum = ref(0);

/** Libellé de l'action : nomme la SOURCE (mois précédent) puis la destination, sans ambiguïté. */
function carryLabel(m: string): string {
  return `Reprendre le budget de ${shortMonthLabel(shiftMonth(m, -1))} dans ${shortMonthLabel(m)}`;
}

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
        <h1>Budget — {{ monthLabel(months[0]!) }} → {{ monthLabel(months[12]!) }}</h1>
      </div>
      <div class="toolbar-controls">
        <input type="search" v-model="search" placeholder="Rechercher…" aria-label="Rechercher une enveloppe" />
        <button
          type="button"
          class="secondary"
          :aria-pressed="store.denseMode"
          title="Densité des lignes (compact / normal)"
          @click="store.denseMode = !store.denseMode"
        >
          Densité
        </button>
        <button type="button" @click="openAdd">+ Ajouter une enveloppe</button>
      </div>
    </div>

    <div class="month-tabs" role="tablist" aria-label="Mois de l'année">
      <button class="month-arrow" aria-label="Mois précédent" @click="slide(-1)">◀</button>
      <span class="year-cell">{{ yearOfWindow }}</span>
      <button
        v-for="m in yearMonths"
        :key="m"
        class="month-tab"
        :class="{ active: focusedMonth === m }"
        :aria-label="`Cibler ${shortMonthLabel(m)}`"
        @click="selectMonthTab(m)"
      >{{ shortMonthLabel(m).split(' ')[0] }}</button>
      <button class="month-arrow" aria-label="Mois suivant" @click="slide(1)">▶</button>
    </div>

    <AppAlerts />

    <div v-if="uncategorizedCount > 0" class="alert warn" role="alert">
      <span class="alert-text">
        {{ uncategorizedCount }} transaction{{ uncategorizedCount > 1 ? 's' : '' }} dépensière{{ uncategorizedCount > 1 ? 's' : '' }}
        sans enveloppe sur les comptes du budget ({{ shortMonthLabel(focusedMonth) }}) : à catégoriser.
      </span>
    </div>

    <div class="grid-scroll">
      <table class="ynab-grid" :class="{ dense: store.denseMode }">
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
                :aria-label="carryLabel(m)"
                :title="carryLabel(m)"
                @click="carryOver(m)"
              ><IconAction name="carry" /></button>
              <div class="hdr-stack">
                <div class="hdr-line"><span>{{ notBudgetedOf(shiftMonth(m, -1)) < 0 ? 'Sur-budgeté en' : 'Non budgété en' }} {{ shortMonthLabel(shiftMonth(m, -1)) }}</span><span class="hdr-val">{{ formatMins(notBudgetedOf(shiftMonth(m, -1))) }}</span></div>
                <div class="hdr-line"><span>Sur-dépensé en {{ shortMonthLabel(shiftMonth(m, -1)) }}</span><span class="hdr-val">{{ formatMins(-overspentOf(shiftMonth(m, -1))) }}</span></div>
                <div class="hdr-line"><span>Revenus de {{ shortMonthLabel(m) }}</span><span class="hdr-val">{{ formatMins(incomeOf(m)) }}</span></div>
                <div class="hdr-line"><span>Budgété en {{ shortMonthLabel(m) }}</span><span class="hdr-val">{{ formatMins(-budgetedTotalOf(m)) }}</span></div>
                <div class="hdr-line carry-bottom" :class="{ negative: carryBottoms[m] < 0 }"><span>= {{ formatMins(Math.abs(carryBottoms[m]!)) }} {{ carryBottoms[m]! < 0 ? 'Sur-budgeté' : 'Disponible à budgéter' }}</span></div>
              </div>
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
        </thead>
        <tbody>
          <template v-for="r in rows" :key="r.group.group_id">
            <tr class="group-row">
              <td class="sticky-col">
                <button
                  type="button"
                  class="icon-btn chevron-btn"
                  :class="{ collapsed: isCollapsedGroup(r.group) }"
                  :aria-label="isCollapsedGroup(r.group) ? `Déplier le groupe ${r.group.name}` : `Replier le groupe ${r.group.name}`"
                  @click="toggleGroup(r.group.group_id)"
                ><IconAction name="chevron" /></button>
                <template v-if="editingGroup?.id === r.group.group_id">
                  <input type="text" v-model="editingGroup.text" @keyup.enter="confirmEditGroup" @keyup.esc="editingGroup = null" aria-label="Nouveau nom du groupe" />
                  <button type="button" class="icon-btn" aria-label="Valider le nouveau nom" title="Valider le nouveau nom" @click="confirmEditGroup"><IconAction name="check" /></button>
                </template>
                <button v-else type="button" class="label-link" :title="r.group.name" @click="startEditGroup(r.group.group_id, r.group.name)">{{ r.group.name }}</button>
              </td>
              <template v-for="m in months" :key="`g-${r.group.group_id}-${m}`">
                <td class="num" :class="[amountClass(groupTotalsOf(r.group.group_id, m).budgeted), { 'focused-col': m === focusedMonth }]"><strong>{{ formatMinsDash(groupTotalsOf(r.group.group_id, m).budgeted) }}</strong></td>
                <td class="num" :class="[amountClass(groupTotalsOf(r.group.group_id, m).spent), { 'focused-col': m === focusedMonth }]"><strong>{{ formatMinsDash(-groupTotalsOf(r.group.group_id, m).spent) }}</strong></td>
                <td class="num" :class="[balanceClass(groupTotalsOf(r.group.group_id, m).balance), { 'focused-col': m === focusedMonth }]"><strong>{{ formatMinsDash(groupTotalsOf(r.group.group_id, m).balance) }}</strong></td>
              </template>
            </tr>
            <template v-if="!isCollapsedGroup(r.group)">
              <tr v-for="c in r.cats" :key="`${r.group.group_id}-${c.category_id}`">
                <td class="sticky-col">
                  <template v-if="editingCat?.id === c.category_id">
                    <input type="text" v-model="editingCat.text" @keyup.enter="confirmEditCat" @keyup.esc="editingCat = null" :aria-label="`Nouveau nom pour ${c.name}`" />
                    <button type="button" class="icon-btn" aria-label="Valider le nouveau nom" title="Valider le nouveau nom" @click="confirmEditCat"><IconAction name="check" /></button>
                  </template>
                  <button v-else type="button" class="label-link" :title="catDisplayName(c.name, r.group.name)" @click="startEditCat(c.category_id, c.name)">
                    {{ catDisplayName(c.name, r.group.name) }}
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
                      @keyup.enter="onBudgetBlur(m, c.category_id)"
                    />
                  </td>
                  <td class="num" :class="[amountClass(catIndex[m]![c.category_id]?.spent_mins ?? 0), { 'focused-col': m === focusedMonth }]">{{ formatMinsDash(-(catIndex[m]![c.category_id]?.spent_mins ?? 0)) }}</td>
                  <td class="num" :class="[balanceClass(catIndex[m]![c.category_id]?.balance_mins ?? 0), { 'focused-col': m === focusedMonth }]">
                    {{ formatMinsDash(catIndex[m]![c.category_id]?.balance_mins ?? 0) }}
                  </td>
                </template>
              </tr>
            </template>
          </template>
        </tbody>
      </table>
    </div>

    <AppModal v-if="carryTarget" title="Reprendre les allocations ?" @close="cancelCarry">
      <p>
        Remplacer les allocations de <strong>{{ shortMonthLabel(carryTarget) }}</strong> par celles de
        <strong>{{ shortMonthLabel(shiftMonth(carryTarget, -1)) }}</strong> (Σ {{ formatMins(carrySum) }}) ?
      </p>
      <div class="modal-actions">
        <button type="button" @click="confirmCarry">Confirmer</button>
        <button type="button" class="secondary" @click="cancelCarry">Annuler</button>
      </div>
    </AppModal>

    <AppModal v-if="addOpen" title="Ajouter une enveloppe" @close="addOpen = false">
      <form class="modal-body" @submit.prevent="confirmAdd">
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
    </AppModal>
  </section>
</template>

<style scoped>
/* CR-1 : la vue remplit la hauteur restante avec un padding d'air (comme le registre) ;
   la grille défile en interne (deux axes) : en-tête sticky en haut. */
.budget-view { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; padding: 16px 24px 24px; }
.modal-body { display: flex; flex-direction: column; gap: 12px; }
.budget-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.toolbar-controls { display: flex; align-items: center; gap: 8px; }
.toolbar-controls input[type="search"] { width: 240px; }
/* U4 : barre d'onglets de mois (chrome YNAB4) — cellule d'année + 12 onglets, actif bleu. */
.month-tabs { display: flex; align-items: stretch; gap: 2px; overflow-x: auto; flex-shrink: 0; }
.year-cell {
  display: inline-flex; align-items: center; padding: 6px 14px; font-weight: 700;
  background: var(--chrome); color: var(--on-band); border-radius: 6px 0 0 6px;
}
.month-arrow { background: var(--chrome); color: var(--chrome-muted); border-radius: 0; padding: 6px 8px; font-size: 0.7rem; }
.month-arrow:hover { background: var(--chrome-2); }
.month-arrow:last-child { border-radius: 0 6px 6px 0; }
.month-tab {
  background: var(--chrome-3); color: var(--chrome-text); border-radius: 0; padding: 6px 12px; font-size: 0.85rem;
  text-transform: capitalize;
}
.month-tab:hover { background: var(--chrome-4); }
.month-tab.active { background: var(--sage); color: #fff; font-weight: 700; }
/* flex: 0 1 auto : la carte suit la hauteur du tableau (pas de grand vide blanc),
   mais se contracte et fait défiler en interne quand le tableau dépasse le viewport. */
.grid-scroll { flex: 0 1 auto; min-height: 0; overflow: auto; background: color-mix(in srgb, var(--card) 92%, transparent); border: 1px solid var(--glass-border); border-radius: var(--glass-radius); }
/* Feuille de calcul lisible : borders separados (sticky fiable), colonnes à largeur minimale. */
.ynab-grid { width: auto; min-width: 100%; border-collapse: separate; border-spacing: 0; }
.ynab-grid td.num,
.ynab-grid th.num { white-space: nowrap; font-variant-numeric: tabular-nums; min-width: 92px; }
.ynab-grid th.sticky-col,
.ynab-grid td.sticky-col {
  position: sticky; left: 0; background: color-mix(in srgb, var(--card) 92%, transparent); z-index: 2;
  border-right: 1px solid var(--border); min-width: 200px;
  /* Cue de défilement horizontal : ombre portée du bord droit de la colonne figée. */
  box-shadow: 6px 0 8px -6px rgb(0 0 0 / 0.25);
}
.ynab-grid thead th { vertical-align: top; }
/* Lignes de groupe : bandeau discret + libellé en gras pour hiérarchiser. */
.ynab-grid tr.group-row td,
.ynab-grid tr.group-row td.sticky-col { background: color-mix(in srgb, var(--card) 92%, transparent); }
.ynab-grid tr.group-row .label-link { font-weight: 700; }
/* Mois ciblé : teinte de colonne continue (y compris lignes de groupe), hover par-dessus. */
.ynab-grid tbody tr td.focused-col { background: var(--col-focused-bg); }
.ynab-grid tbody tr:not(.group-row):hover td,
.ynab-grid tbody tr:not(.group-row):hover td.sticky-col { background: var(--cell-hover); }
/* Séparateurs verticaux entre groupes de mois (corps + sous-en-tête). */
.ynab-grid tbody tr td:nth-child(3n+2) { border-left: 1px solid var(--border); }
.ynab-grid thead tr:nth-child(2) th:nth-child(3n+2) { border-left: 1px solid var(--border); }
/* En-tête de mois : chrome sombre, texte piloté par --head-fg/--head-sub (hérité par les
   enfants) ; le mois ciblé inverse en teinte bleue lisible dans les deux thèmes. */
.ynab-grid thead tr:first-child th {
  position: sticky; top: 0; z-index: 3; background: var(--chrome); color: var(--on-band);
  --head-fg: var(--on-band); --head-sub: var(--chrome-muted);
}
.ynab-grid thead tr:first-child th.focused-month {
  background: var(--blue-tint); color: var(--head-fg);
  --head-fg: var(--blue); --head-sub: var(--blue);
  outline: 2px solid var(--blue); outline-offset: -2px;
}
/* Le coin figé (ENVELOPPES) doit passer AU-DESSUS des en-têtes de mois défilés :
   même z-index que la première ligne = ordre du document perdant, d'où z-index supérieur. */
.ynab-grid thead tr:first-child th.sticky-col { z-index: 4; }
.ynab-grid thead tr:first-child th .month-label { color: var(--head-fg); }
.ynab-grid thead tr:first-child th .rta { color: var(--head-sub); }
.ynab-grid thead tr:first-child th .rta.negative { color: var(--danger); }
.ynab-grid thead tr:first-child th .carry { color: var(--head-sub); }
.ynab-grid thead tr:first-child th:not(.sticky-col) { border-left: 1px solid color-mix(in srgb, var(--head-fg) 22%, transparent); }
/* Sous-en-tête (Budgetisé/Dépenses/Solde) : bandeau calme, jamais plus bruyant que les données. */
/* SPEC-glass-views : sous-en-tête en verre renforcé (non collant). */
.ynab-grid thead tr:nth-child(2) th { background: var(--glass-bg-strong); color: var(--muted); font-size: 0.72rem; letter-spacing: 0.03em; }
.month-label { background: transparent; color: inherit; padding: 0; font-weight: 700; text-transform: none; }
.carry { margin-left: 6px; }
.rta { font-size: 0.75rem; font-weight: 400; color: var(--muted); }
.rta.negative { color: var(--danger); font-weight: 700; }
/* UX-B2 : densité « dense data table » — lignes ~28 px (guide uxatom : 28 px compact,
   jamais sous 24 px). Surchage local à .ynab-grid uniquement ; le style global
   d'App.vue (th, td { padding: 8px 10px }) n'est pas modifié. */
.ynab-grid td,
.ynab-grid th { padding-top: 4px; padding-bottom: 4px; }
/* Densité compacte partagée (pb.density) : cellules resserrées, police réduite. */
.ynab-grid.dense td,
.ynab-grid.dense th { padding: 2px 6px; font-size: 0.85rem; }
/* Saisie des montants : cellule transparente au repos, bordure au survol, anneau au focus.
   UX-B2 : taille de police uniforme avec les autres cellules du corps (herit 1 rem). */
.ynab-grid td.num input.num { width: 100%; padding: 2px 6px; font-size: inherit; border-color: transparent; background: transparent; }
.ynab-grid td.num input.num:hover { border-color: var(--border); background: var(--card); }
.ynab-grid td.num input.num:focus { border-color: var(--accent); background: var(--card); outline: none; box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 30%, transparent); }
/* CR-5 FR-16 : pastilles de solde (toujours visibles, même en colonne ciblée), zéros atténués. */
.ynab-grid td.num.zero { color: var(--muted); }
.ynab-grid tbody tr td.num.pill-pos { background: var(--green-tint); color: var(--green); }
.ynab-grid tbody tr td.num.pill-neg { background: var(--danger-bg); color: var(--danger); }
.chevron-btn svg { transition: transform 0.12s ease; }
.chevron-btn.collapsed svg { transform: rotate(-90deg); }
/* Mono-ligne tronquée (budget-ellipsis) : le nom complet reste accessible via :title. */
.label-link { display: block; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: none; border: 0; padding: 0; color: inherit; font: inherit; cursor: text; text-align: left; }
.label-link:hover { color: var(--accent); }

/* En-tête de mois façon YNAB4 : lignes empilées (Revenus de…, Budgété en…,
   Sur-dépensé en…, Non budgété/Sur-budgeté en…, report cumulatif en pied). */
.hdr-stack { display: flex; flex-direction: column; gap: 1px; margin-top: 4px; font-size: 0.68rem; font-weight: 400; line-height: 1.35; text-align: right; opacity: 0.9; }
.hdr-line { display: flex; justify-content: space-between; gap: 10px; }
.hdr-val { font-variant-numeric: tabular-nums; white-space: nowrap; }
.hdr-line.carry-bottom { font-weight: 700; }
.hdr-line.carry-bottom.negative { color: var(--danger); }
/* Avertissement « transactions à catégoriser » (même rendu qu'AppAlerts). */
.alert.warn { display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-radius: 12px; background: var(--glass-bg-strong); border: 1px solid var(--glass-border); color: var(--warn-text); }
</style>
