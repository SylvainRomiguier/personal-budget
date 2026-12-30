<script setup lang="ts">
import { computed, onMounted, ref, watch, type Directive } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import IconAction from '../components/IconAction.vue';
import AppAlerts from '../components/AppAlerts.vue';
import AppModal from '../components/AppModal.vue';
import NetWorthChart from '../components/NetWorthChart.vue';
import { formatMins } from '../utils/money.js';
import { currentMonthKey, lastDayOfMonth, monthLabel } from '../utils/dates.js';

const store = useBudgetStore();
onMounted(() => { void store.init(); });

// --- Onglets façon YNAB4 (SPEC.md §6) ---

type TabId = 'category' | 'payee' | 'trends' | 'income' | 'networth';
const tabs: Array<{ id: TabId; label: string }> = [
  { id: 'category', label: 'Dépenses par catégorie' },
  { id: 'payee', label: 'Dépenses par bénéficiaire' },
  { id: 'trends', label: 'Tendances des dépenses' },
  { id: 'income', label: 'Revenus v. Dépenses' },
  { id: 'networth', label: 'Valeur nette' },
];
const activeTab = ref<TabId>('category');

// --- Onglet 1 : dépenses par enveloppe (existant, conservé tel quel) ---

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

// --- Onglet « Valeur nette » (façon YNAB4, SPEC.md §5-§6) ---

const nwFrom = ref('');
const nwTo = ref('');
const showAccounts = ref(false);
const nwSelection = ref<Record<string, boolean>>({}); // sélection engagée ; absence de clé = inclus
const nwDraft = ref<Record<string, boolean>>({});     // brouillon de la modale, engagé sur « Terminé »

function isChecked(draft: Record<string, boolean>, id: string): boolean {
  return draft[id] !== false;
}

/** Sélecteur de comptes façon YNAB4 : modale groupée (budget / hors budget / clôturés),
 *  tri alphabétique, cases de groupe indéterminées, Annuler/Terminé (engagement différé). */
const vIndeterminate: Directive<HTMLElement, boolean> = {
  mounted: (el, binding) => { (el as HTMLInputElement).indeterminate = !!binding.value; },
  updated: (el, binding) => { (el as HTMLInputElement).indeterminate = !!binding.value; },
};

function openAccountsPicker(): void {
  nwDraft.value = Object.fromEntries(store.allAccounts.map((a) => [a.id, isChecked(nwSelection.value, a.id)]));
  showAccounts.value = true;
}

function toggleDraft(id: string): void {
  nwDraft.value = { ...nwDraft.value, [id]: !isChecked(nwDraft.value, id) };
}

const accountGroups = computed(() => {
  const all = [...store.allAccounts].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const open = all.filter((a) => a.closed_at === null);
  return [
    { key: 'on', label: 'Comptes du budget', accounts: open.filter((a) => a.on_budget) },
    { key: 'off', label: 'Comptes hors budget', accounts: open.filter((a) => !a.on_budget) },
    { key: 'closed', label: 'Comptes clôturés', accounts: all.filter((a) => a.closed_at !== null) },
  ].filter((g) => g.accounts.length > 0);
});

function groupChecked(g: { accounts: Array<{ id: string }> }): boolean {
  return g.accounts.every((a) => isChecked(nwDraft.value, a.id));
}

function groupIndeterminate(g: { accounts: Array<{ id: string }> }): boolean {
  return !groupChecked(g) && g.accounts.some((a) => isChecked(nwDraft.value, a.id));
}

function toggleGroup(g: { accounts: Array<{ id: string }> }): void {
  const target = !groupChecked(g);
  const next = { ...nwDraft.value };
  for (const a of g.accounts) next[a.id] = target;
  nwDraft.value = next;
}

function selectAllDraft(value: boolean): void {
  nwDraft.value = Object.fromEntries(store.allAccounts.map((a) => [a.id, value]));
}

function commitAccounts(): void {
  nwSelection.value = nwDraft.value;
  showAccounts.value = false;
  reloadNetWorth();
}

const selectedIds = computed(() => store.allAccounts.filter((a) => isChecked(nwSelection.value, a.id)).map((a) => a.id));

function reloadNetWorth(): void {
  void store.loadNetWorth({
    from: nwFrom.value || undefined,
    to: nwTo.value || undefined,
    accounts: selectedIds.value.length === store.allAccounts.length ? undefined : selectedIds.value,
  });
}

// Chargement paresseux à la première ouverture de l'onglet ; puis remplissage des
// filtres période une seule fois (comme la reference « décembre 2024 to décembre 2026 »).
watch(activeTab, (tab) => {
  if (tab === 'networth' && store.netWorth === null) reloadNetWorth();
});
// immediate : si la série est déjà chargée au montage (retour sur l'onglet dans la
// même session), les champs période sont renseignés aussitôt — sinon ils restent vides.
watch(
  () => store.netWorth,
  (r) => {
    if (r && nwFrom.value === '' && r.months.length > 0) {
      nwFrom.value = r.months[0]!.month;
      nwTo.value = r.months[r.months.length - 1]!.month;
    }
  },
  { immediate: true },
);

/** Tendance d'un mois vs le précédent : 'up' | 'down' | 'flat'. */
function trend(i: number): 'up' | 'down' | 'flat' {
  const points = store.netWorth?.months ?? [];
  if (i === 0 || i >= points.length) return 'flat';
  const cur = points[i]!.net_worth_mins;
  const prev = points[i - 1]!.net_worth_mins;
  return cur > prev ? 'up' : cur < prev ? 'down' : 'flat';
}
</script>

<template>
  <section class="report-view">
    <h1>Rapports</h1>
    <AppAlerts />

    <nav class="rn-tabs" role="tablist" aria-label="Rapports">
      <button
        v-for="t in tabs"
        :key="t.id"
        type="button"
        role="tab"
        :aria-selected="activeTab === t.id"
        :class="{ 'rn-tab--active': activeTab === t.id }"
        @click="activeTab = t.id"
      >
        {{ t.label }}
      </button>
    </nav>

    <!-- Onglet 1 : dépenses par enveloppe (existant) -->
    <template v-if="activeTab === 'category'">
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
    </template>

    <!-- Onglets stubs -->
    <div v-else-if="activeTab === 'payee' || activeTab === 'trends' || activeTab === 'income'" class="card">
      <p class="muted">À venir — ce rapport sera disponible dans une prochaine version.</p>
    </div>

    <!-- Onglet « Valeur nette » façon YNAB4 -->
    <div v-else class="rn">
      <div class="rn-head">
        <h2>Valeur nette</h2>
        <span class="rn-head-actions">
          <button type="button" disabled title="À venir">Exporter</button>
          <button type="button" disabled title="À venir">Imprimer</button>
        </span>
      </div>

      <div class="rn-filters">
        <div class="rn-filter-row">
          <span class="rn-filter-label">Période :</span>
          <span class="rn-filter-value">
            <input type="month" v-model="nwFrom" aria-label="Période : du" @change="reloadNetWorth" />
            à
            <input type="month" v-model="nwTo" aria-label="Période : au" @change="reloadNetWorth" />
          </span>
        </div>
        <div class="rn-filter-row">
          <span class="rn-filter-label">Catégories :</span>
          <span class="rn-filter-muted">Toutes les catégories</span>
        </div>
        <div class="rn-filter-row">
          <span class="rn-filter-label">Bénéficiaires :</span>
          <span class="rn-filter-muted">Tous les bénéficiaires</span>
        </div>
        <div class="rn-filter-row">
          <span class="rn-filter-label">Comptes :</span>
          <button type="button" class="rn-link" @click="openAccountsPicker">
            Comptes sélectionnés… ▾
          </button>
        </div>
      </div>

      <div class="rn-body">
        <div class="rn-chart-card">
          <div class="rn-legend">
            <div class="rn-legend-item">
              <span class="rn-swatch rn-swatch--debt"></span>
              <span class="rn-legend-label">Dettes</span>
              <strong v-if="store.netWorth">{{ formatMins(store.netWorth.totals.debts_mins) }}</strong>
            </div>
            <div class="rn-legend-item">
              <span class="rn-swatch rn-swatch--asset"></span>
              <span class="rn-legend-label">Actifs</span>
              <strong v-if="store.netWorth">{{ formatMins(store.netWorth.totals.assets_mins) }}</strong>
            </div>
            <div class="rn-legend-item">
              <span class="rn-swatch rn-swatch--net"></span>
              <span class="rn-legend-label">Valeur nette</span>
              <strong v-if="store.netWorth">{{ formatMins(store.netWorth.totals.net_worth_mins) }}</strong>
            </div>
          </div>
          <NetWorthChart v-if="store.netWorth && store.netWorth.months.length > 0" :points="store.netWorth.months" />
          <p v-else class="muted">Aucune donnée sur la période.</p>
        </div>

        <aside class="rn-months">
          <table>
            <thead>
              <tr><th>Mois</th><th class="num">Valeur nette</th></tr>
            </thead>
            <tbody>
              <tr v-for="(p, i) in store.netWorth?.months ?? []" :key="p.month">
                <td>
                  <span class="rn-tri" :class="`rn-tri--${trend(i)}`" aria-hidden="true">
                    {{ trend(i) === 'up' ? '▲' : trend(i) === 'down' ? '▼' : '–' }}
                  </span>
                  {{ monthLabel(p.month) }}
                </td>
                <td class="num">{{ formatMins(p.net_worth_mins) }}</td>
              </tr>
            </tbody>
          </table>
        </aside>
      </div>
    </div>

    <!-- Sélecteur de comptes façon YNAB4 : groupes + Select All/None + Annuler/Terminé -->
    <AppModal v-if="showAccounts" title="Comptes" @close="showAccounts = false">
      <div class="rn-pick-links">
        <button type="button" class="rn-link" @click="selectAllDraft(true)">Tout sélectionner</button>
        <button type="button" class="rn-link" @click="selectAllDraft(false)">Tout désélectionner</button>
      </div>
      <div class="rn-pick-list">
        <div v-for="g in accountGroups" :key="g.key" class="rn-pick-group">
          <label class="rn-pick-group-label">
            <input v-indeterminate="groupIndeterminate(g)" type="checkbox" :checked="groupChecked(g)" @change="toggleGroup(g)" />
            <strong>{{ g.label }}</strong>
          </label>
          <label v-for="a in g.accounts" :key="a.id" class="rn-pick-account">
            <input type="checkbox" :checked="isChecked(nwDraft, a.id)" @change="toggleDraft(a.id)" />
            {{ a.name }}
          </label>
        </div>
      </div>
      <div class="modal-actions">
        <button class="secondary" @click="showAccounts = false">Annuler</button>
        <button @click="commitAccounts">Terminé</button>
      </div>
    </AppModal>
  </section>
</template>

<style scoped>
/* Vue pleine largeur comme le budget (main.canvas) : elle remplit le canvas avec un padding d'air. */
.report-view { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; padding: 16px 24px 24px; overflow-y: auto; }

/* ---- Barre d'onglets (SPEC-glass-views : pilules glass, actif sauge) ---- */
.rn-tabs { display: flex; gap: 6px; background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur)); padding: 6px; border: 1px solid var(--glass-border); border-radius: var(--glass-radius); box-shadow: var(--glass-shadow-sm); }
.rn-tabs button {
  background: var(--glass-bg-strong); border: 1px solid var(--glass-border);
  padding: 6px 14px; border-radius: 999px; font-size: 13px; cursor: pointer; color: var(--text);
}
.rn-tabs button:hover { background: var(--cell-hover); }
.rn-tabs button.rn-tab--active { background: var(--sage); border-color: var(--sage); color: #fff; font-weight: 600; }

/* ---- Zone « Valeur nette » ---- */
.rn { border: 1px solid var(--glass-border); background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur)); border-radius: var(--glass-radius-lg); box-shadow: var(--glass-shadow-sm); }
.rn-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; border-bottom: 1px solid var(--border); }
.rn-head h2 { margin: 0; font-size: 20px; font-weight: 600; }
.rn-head-actions button { margin-left: 6px; }
.rn-head-actions button:disabled { opacity: 0.5; cursor: default; }

.rn-filters { background: var(--glass-bg-strong); border-bottom: 1px solid var(--glass-border); padding: 10px 16px; display: grid; gap: 4px; }
.rn-filter-row { display: flex; gap: 8px; align-items: center; font-size: 13px; }
.rn-filter-label { min-width: 110px; font-weight: 600; color: var(--text); }
.rn-filter-muted { color: var(--muted); }
.rn-link { background: none; border: none; color: var(--blue); cursor: pointer; padding: 0; font-size: 13px; text-decoration: underline; }
.rn-filters input[type='month'] { border: none; background: none; color: var(--blue); font-size: 13px; padding: 0; }
.rn-pick-links { display: flex; gap: 16px; padding-bottom: 6px; }
.rn-pick-list { max-height: 320px; overflow-y: auto; display: grid; gap: 2px; }
.rn-pick-group-label { font-size: 13px; display: flex; gap: 6px; align-items: center; padding: 4px 0; }
.rn-pick-account { font-size: 12px; display: flex; gap: 6px; align-items: center; padding: 2px 0 2px 24px; }

/* SPEC N1 : position: relative → contenant des blocs de l'enfant absolu .rn-months. */
.rn-body { position: relative; display: grid; grid-template-columns: 1fr 300px; }
.rn-chart-card { padding: 12px 16px; min-width: 0; }
.rn-legend { display: flex; justify-content: flex-end; gap: 24px; padding: 4px 8px 8px 0; }
.rn-legend-item { display: grid; grid-template-columns: auto auto; grid-template-rows: auto auto; column-gap: 6px; align-items: center; }
.rn-legend-item strong { grid-column: 1 / -1; font-size: 18px; }
.rn-swatch { display: inline-block; width: 12px; height: 12px; }
.rn-swatch--debt { background: var(--ynab-debt); }
.rn-swatch--asset { background: var(--ynab-asset); }
.rn-swatch--net { background: var(--ynab-line); height: 4px; }
.rn-legend-label { font-size: 12px; color: var(--muted); }

/* SPEC N1 : le panneau des mois est en flux absolu — il ne contribue pas à la hauteur
   de la grille (la carte graphique la règle seule) ; top/bottom l'étirent exactement à
   cette hauteur, avec défilement interne quand la liste déborde. */
.rn-months { position: absolute; top: 0; right: 0; bottom: 0; width: 300px; background: var(--ynab-panel); color: var(--ynab-panel-text); overflow-y: auto; }
.rn-months table { width: 100%; border-collapse: collapse; font-size: 12px; }
.rn-months th { text-align: left; font-weight: 600; color: var(--ynab-panel-muted); padding: 8px 10px; border-bottom: 1px solid var(--ynab-line); }
.rn-months th.num, .rn-months td.num { text-align: right; }
.rn-months td { padding: 5px 10px; border-bottom: 1px solid var(--chrome-3); }
.rn-tri--up { color: #7ee2a8; }
.rn-tri--down { color: #ff8d85; }
.rn-tri--flat { color: var(--ynab-panel-muted); }
</style>