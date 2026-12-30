<script setup lang="ts">
/**
 * Registre (/compte/:id) — SPEC.md UX : grille pleine largeur (canvas), colonne « Montant »
 * fusionnée signée, en-tête sticky + colonnes R/Date figées (C2), contrôles de colonnes
 * (visibilité, densité, redimensionnement persistés — C3), barre d'outils recherche + dates,
 * édition en place cellule par cellule, ligne brouillon, suppression confirmée, réconciliation.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useBudgetStore } from '../stores/budget.js';
import { accountBalanceMins } from '../utils/balance.js';
import { formatMins, parseAmountInput } from '../utils/money.js';
import { currentDateKey, currentMonthKey, shiftMonth } from '../utils/dates.js';
import { normalize } from '../utils/fuzzy.js';
import AppModal from '../components/AppModal.vue';
import AppAlerts from '../components/AppAlerts.vue';
import TransactionRow from '../components/TransactionRow.vue';
import DraftRow, { type Draft } from '../components/DraftRow.vue';
import type { Transaction } from '../api/types.js';

type ResizableCol = 'payee' | 'category' | 'note' | 'amount';
type DatePreset = 'all' | 'this' | 'last' | 'year';

const route = useRoute();
const store = useBudgetStore();

const accountId = computed(() => String(route.params.id ?? ''));
const account = computed(() => store.allAccounts.find((a) => a.id === accountId.value));
const workingBalance = computed(() => (account.value ? accountBalanceMins(account.value, store.transactions) : 0));

// --- barre d'outils : recherche + filtre de dates (AC-2, client-side) ---
const search = ref('');
const datePreset = ref<DatePreset>('all');

// --- SPEC C3 : contrôles de colonnes persistés (localStorage, clés préfixées pb.) ---
const colWidths = ref<Partial<Record<ResizableCol, number>>>({});
const visibleCols = ref({ category: true, note: true });
// Densité : état partagé du store (pb.density, partagé avec BudgetView) — pas de ref locale.
const colsOpen = ref(false);

const WIDTH_KEY = (id: string): string => `pb.register.cols.${id}`;
const VIS_KEY = 'pb.register.cols.visible';

function loadPrefs(): void {
  try {
    colWidths.value = JSON.parse(localStorage.getItem(WIDTH_KEY(accountId.value)) ?? '{}') as Partial<Record<ResizableCol, number>>;
  } catch {
    colWidths.value = {};
  }
  try {
    const v = JSON.parse(localStorage.getItem(VIS_KEY) ?? 'null') as { category?: boolean; note?: boolean } | null;
    if (v && typeof v === 'object') visibleCols.value = { category: v.category !== false, note: v.note !== false };
  } catch {
    /* conserve les défauts */
  }
}

// AC-2.4 : les filtres se réinitialisent au changement de compte ; les préférences de colonnes
// sont rechargées pour le compte visité.
watch(accountId, () => {
  search.value = '';
  datePreset.value = 'all';
  draft.value = null;
  loadPrefs();
});

watch(colWidths, (v) => {
  try {
    localStorage.setItem(WIDTH_KEY(accountId.value), JSON.stringify(v));
  } catch {
    /* stockage indisponible */
  }
}, { deep: true });
watch(visibleCols, (v) => {
  try {
    localStorage.setItem(VIS_KEY, JSON.stringify(v));
  } catch {
    /* stockage indisponible */
  }
}, { deep: true });

const hasCustomWidths = computed(() => Object.keys(colWidths.value).length > 0);

function widthStyle(col: ResizableCol): Record<string, string> | undefined {
  const w = colWidths.value[col];
  return w ? { width: `${w}px` } : undefined;
}

/** SPEC C3 AC3.1 : poignée de redimensionnement (drag = largeur, double-clic = reset de la colonne). */
function startResize(col: ResizableCol, e: MouseEvent): void {
  e.preventDefault();
  const th = (e.target as HTMLElement).closest('th');
  const startW = th?.getBoundingClientRect().width ?? 120;
  const startX = e.clientX;
  const move = (ev: MouseEvent): void => {
    colWidths.value = { ...colWidths.value, [col]: Math.max(60, Math.round(startW + ev.clientX - startX)) };
  };
  const up = (): void => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

function resetCol(col: ResizableCol): void {
  const rest: Partial<Record<ResizableCol, number>> = { ...colWidths.value };
  delete rest[col];
  colWidths.value = rest;
}

function resetWidths(): void {
  colWidths.value = {};
}

// B1 (PR #6) : un transfert est une ligne unique ; il appartient aux DEUX registres —
// on l'inclut quand le compte courant en est l'une ou l'autre des parties.
const accountRows = computed(() =>
  store.transactions
    .filter(
      (t) =>
        t.account_id === accountId.value ||
        (t.type === 'transfer' && t.transfer_account_id === accountId.value),
    )
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
);

// B1 : montant affiché selon la perspective du compte courant — un transfert est un
// DÉBIT vu de la source, un CRÉDIT vu de la destination (magnitude stockée positive).
function viewAmount(t: Transaction): number {
  if (t.type === 'transfer') {
    return t.account_id === accountId.value ? -t.amount_mins : t.amount_mins;
  }
  return t.amount_mins;
}

function inDatePreset(date: string): boolean {
  switch (datePreset.value) {
    case 'all':
      return true;
    case 'this':
      return date.startsWith(currentMonthKey());
    case 'last':
      return date.startsWith(shiftMonth(currentMonthKey(), -1));
    case 'year':
      return date.startsWith(currentMonthKey().slice(0, 4));
  }
}

const rows = computed(() => {
  const q = search.value.trim().toLowerCase();
  return accountRows.value.filter(
    (t) =>
      inDatePreset(t.date) &&
      (q === '' || (t.payee ?? '').toLowerCase().includes(q) || (t.note ?? '').toLowerCase().includes(q)),
  );
});

// --- pied de page : toujours sur TOUTES les transactions du compte (AC-2.3) ---
function contribution(t: Transaction): number {
  if (t.type === 'transfer') {
    if (t.account_id === accountId.value) return -t.amount_mins;
    if (t.transfer_account_id === accountId.value) return t.amount_mins;
    return 0;
  }
  return t.account_id === accountId.value ? t.amount_mins : 0;
}

const clearedSum = computed(() => accountRows.value.reduce((s, t) => s + (t.cleared ? contribution(t) : 0), 0));
const unclearedSum = computed(() => accountRows.value.reduce((s, t) => s + (t.cleared ? 0 : contribution(t)), 0));
const opening = computed(() => account.value?.opening_balance_mins ?? 0);
const clearedBalance = computed(() => opening.value + clearedSum.value);

// --- SPEC F3 : options des combobox fuzzy « Enveloppe » / « Compte destination » ---
// Enveloppe : catégories actives, groupées dans l'ordre des groupes du store
// (miroir des anciens <optgroup> ; groupLabel = nom du groupe).
const envelopeOptions = computed(() =>
  store.groups.flatMap((g) =>
    store.categories
      .filter((c) => c.group_id === g.id && c.deleted_at === null)
      .map((c) => ({ id: c.id, label: c.name, groupLabel: g.name })),
  ),
);

// Bénéficiaires connus (payee-fuzzy) : distincts, non vides, dédupliqués en
// insensible casse/accents (première écriture conservée), triés 'fr'. L'id est le
// libellé : en saisie libre la valeur validée est le texte tapé (ou l'id d'une
// option existante, aligné par FuzzyCombobox) — pas d'identifiant persistant.
const payeeOptions = computed(() => {
  const byKey = new Map<string, string>();
  for (const t of store.transactions) {
    const payee = t.payee?.trim();
    if (!payee) continue;
    const key = normalize(payee);
    if (!byKey.has(key)) byKey.set(key, payee);
  }
  return [...byKey.values()]
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .map((payee) => ({ id: payee, label: payee }));
});

// Compte destination (transferts) : comptes ouverts hors compte courant.
const accountOptions = computed(() =>
  store.openAccounts.filter((x) => x.id !== accountId.value).map((a) => ({ id: a.id, label: a.name })),
);

function setError(e: unknown): void {
  store.error = e instanceof Error ? e.message : String(e);
}

// --- ligne brouillon « + Ajouter une transaction » (AC-3.1) ---
// L'état du brouillon vit dans le composant DraftRow (isolation perf : une frappe
// ne redessine que la ligne brouillon, pas les milliers de lignes du registre).
const draft = ref<Draft | null>(null);

function startDraft(): void {
  draft.value = { type: 'expense', date: currentDateKey(), amountText: '', categoryId: '', transferAccountId: '', payee: '', note: '', splits: [] };
}

// --- suppression avec confirmation (AC-3.5) ---
const confirmDelete = ref<Transaction | null>(null);

async function doDelete(): Promise<void> {
  const t = confirmDelete.value;
  if (t === null) return;
  confirmDelete.value = null;
  try {
    await store.removeTransaction(t.id);
  } catch (e) {
    setError(e);
  }
}

// --- réconciliation d'un compte (SPEC.md v3.0) : modale façon YNAB ---
// Deux chemins : saisir un solde cible (ajustement si écart) ou utiliser le solde réglé
// existant (« Utilisez ce montant »). Les non réglées ne sont jamais touchées côté backend.
const reconcileOpen = ref(false);
const reconcileDate = ref(currentDateKey());
const reconcileText = ref('');

/** Texte de saisie monétaire d'un solde en centimes (signé, virgule décimale, sans séparateur de milliers). */
function minsToInputText(m: number): string {
  const sign = m < 0 ? '-' : '';
  const abs = Math.abs(m);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

const reconcileValid = computed(() => parseAmountInput(reconcileText.value) !== null);

function openReconcile(): void {
  reconcileDate.value = currentDateKey();
  reconcileText.value = '';
  reconcileOpen.value = true;
}

async function confirmReconcile(): Promise<void> {
  const balance = parseAmountInput(reconcileText.value);
  if (balance === null) return;
  reconcileOpen.value = false;
  try {
    const result = await store.reconcileAccount(accountId.value, { date: reconcileDate.value, balance_mins: balance });
    let msg = result.adjustment
      ? `Compte réconcilié au ${reconcileDate.value} — ajustement créé (${formatMins(Math.abs(result.difference_mins))} en ${result.adjustment.type === 'income' ? 'revenu' : 'dépense'})`
      : `Compte réconcilié au ${reconcileDate.value} — aucun ajustement, solde déjà conforme`;
    // R7 : une dépense d'ajustement sur un compte du budget doit être affectée à une enveloppe.
    const acc = account.value;
    if (result.adjustment && result.adjustment.type === 'expense' && acc?.on_budget && !result.adjustment.category_id) {
      msg += ' Affectez l\'ajustement à une enveloppe (badge « à classer »).';
    }
    store.info = msg;
  } catch (e) {
    setError(e);
  }
}

// --- Import relevé bancaire LCL + fusion manuelle (SPEC §8) ---
const fileInput = ref<HTMLInputElement | null>(null);
const importReportOpen = ref(false);
const mergeSel = ref<string[]>([]);

/** Vrai s'il existe des lignes d'origine bancaire dans la vue courante. */
const hasBankRows = computed(() => rows.value.some((t) => t.source === 'bank'));

function pickFile(): void {
  fileInput.value?.click();
}

function toggleMerge(id: string): void {
  const i = mergeSel.value.indexOf(id);
  if (i === -1) mergeSel.value.push(id);
  else mergeSel.value.splice(i, 1);
}

/** Paire de fusion valide : exactement une transaction manuelle + une importée. */
const mergePair = computed<{ keep: Transaction; merge: Transaction } | null>(() => {
  const sel = rows.value.filter((t) => mergeSel.value.includes(t.id));
  const manual = sel.filter((t) => t.source !== 'bank');
  const bank = sel.filter((t) => t.source === 'bank');
  return manual.length === 1 && bank.length === 1
    ? { keep: manual[0] as Transaction, merge: bank[0] as Transaction }
    : null;
});

async function onImportFile(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file === undefined) return;
  try {
    const text = await file.text();
    await store.importBankFile(accountId.value, text);
    importReportOpen.value = true;
  } catch (err) {
    setError(err);
  } finally {
    input.value = ''; // permet de réimporter le même fichier
  }
}

async function doMerge(): Promise<void> {
  const pair = mergePair.value;
  if (pair === null) return;
  try {
    await store.mergeTransactions(pair.keep.id, pair.merge.id);
    mergeSel.value = [];
  } catch (err) {
    setError(err);
  }
}

loadPrefs();

onMounted(() => {
  void store.init();
});
</script>

<template>
  <div v-if="account" class="register-view">
    <div class="section-head">
      <h1>{{ account.name }}</h1>
      <span class="badge">Solde travail : {{ formatMins(workingBalance) }}</span>
    </div>

    <AppAlerts />

    <div class="card register-card">
      <!-- AC-2 : barre d'outils recherche + filtre de dates + contrôles de colonnes (C3) -->
      <div class="register-toolbar">
        <input
          type="search"
          class="search-input"
          aria-label="Rechercher (bénéficiaire, note)"
          placeholder="Rechercher (bénéficiaire, note)…"
          v-model="search"
        />
        <select aria-label="Filtrer par date" v-model="datePreset">
          <option value="all">Toutes les dates</option>
          <option value="this">Ce mois-ci</option>
          <option value="last">Le mois dernier</option>
          <option value="year">Cette année</option>
        </select>
        <div class="import-control">
          <input ref="fileInput" type="file" accept=".csv,text/csv,text/plain" style="display: none" @change="onImportFile" />
          <button type="button" class="secondary" title="Importer un relevé bancaire LCL (CSV)" @click="pickFile">
            Importer un relevé
          </button>
        </div>
        <div class="toolbar-spacer" />
        <div class="cols-menu">
          <button type="button" class="secondary" :aria-expanded="colsOpen" aria-haspopup="true" @click="colsOpen = !colsOpen">
            Colonnes
          </button>
          <template v-if="colsOpen">
            <div class="menu-scrim" @click="colsOpen = false" />
            <div class="cols-pop">
              <label class="check"><input type="checkbox" v-model="visibleCols.category" /> Enveloppe</label>
              <label class="check"><input type="checkbox" v-model="visibleCols.note" /> Note</label>
              <button type="button" class="secondary" :disabled="!hasCustomWidths" @click="resetWidths">
                Réinitialiser les largeurs
              </button>
            </div>
          </template>
        </div>
        <button
          type="button"
          class="secondary"
          :aria-pressed="store.denseMode"
          title="Densité des lignes (compact / normal)"
          @click="store.denseMode = !store.denseMode"
        >
          Densité
        </button>
      </div>

      <!-- AC1.4 : conteneur de scroll accessible au clavier -->
      <div class="register-scroll" tabindex="0" role="region" aria-label="Transactions du compte">
        <table class="register" :class="{ dense: store.denseMode }">
          <thead>
            <tr>
              <th v-if="hasBankRows" class="merge-col" title="Sélectionner pour fusionner" />
              <th class="cleared-col" title="Réglée">R</th>
              <th class="date-col">Date</th>
              <th :style="widthStyle('payee')">
                Bénéficiaire<span class="col-resizer" @mousedown="startResize('payee', $event)" @dblclick="resetCol('payee')" />
              </th>
              <th v-if="visibleCols.category" :style="widthStyle('category')">
                Enveloppe<span class="col-resizer" @mousedown="startResize('category', $event)" @dblclick="resetCol('category')" />
              </th>
              <th v-if="visibleCols.note" :style="widthStyle('note')">
                Note<span class="col-resizer" @mousedown="startResize('note', $event)" @dblclick="resetCol('note')" />
              </th>
              <th class="num" :style="widthStyle('amount')">
                Montant<span class="col-resizer" @mousedown="startResize('amount', $event)" @dblclick="resetCol('amount')" />
              </th>
              <th class="actions-col" title="Actions" />
            </tr>
          </thead>
          <tbody>
            <!-- AC-3.1 : ligne brouillon en tête de liste — composant isolé (perf frappe :
                 une frappe ne redessine que la ligne brouillon, pas les ~7 000 lignes du registre) -->
            <DraftRow
              v-if="draft"
              :draft="draft"
              :account-id="accountId"
              :on-budget="account?.on_budget ?? false"
              :show-category="visibleCols.category"
              :show-note="visibleCols.note"
              :has-bank-rows="hasBankRows"
              :payee-options="payeeOptions"
              :envelope-options="envelopeOptions"
              :account-options="accountOptions"
              @saved="draft = null"
              @cancel="draft = null"
            />

            <!-- AC-3.3 : édition en place cellule par cellule — chaque ligne est un composant
                 isolé : l'état d'édition (texte, type, enveloppe) lui est propre, donc une
                 frappe dans une cellule ne redessine que cette ligne. -->
            <TransactionRow
              v-for="t in rows"
              :key="t.id"
              :t="t"
              :account-id="accountId"
              :show-category="visibleCols.category"
              :show-note="visibleCols.note"
              :has-bank-rows="hasBankRows"
              :merged="mergeSel.includes(t.id)"
              :on-budget="account?.on_budget ?? false"
              :payee-options="payeeOptions"
              :envelope-options="envelopeOptions"
              :account-options="accountOptions"
              @delete="confirmDelete = $event"
              @toggle-merge="toggleMerge($event)"
            />
          </tbody>
        </table>
        <p v-if="rows.length === 0" class="muted empty-note">Aucune transaction{{ search || datePreset !== 'all' ? ' pour ces filtres' : '' }}.</p>
      </div>
    </div>

    <!-- AC-3.1 : bouton bas de page façon YNAB4 -->
    <div class="register-footer">
      <button class="add-transaction" @click="startDraft">+ Ajouter une transaction</button>
      <button
        v-if="hasBankRows"
        class="secondary merge-btn"
        :disabled="mergePair === null"
        title="Fusionner : sélectionnez exactement une transaction manuelle et une importée"
        @click="doMerge"
      >
        Fusionner{{ mergeSel.length > 0 ? ` (${mergeSel.length})` : '' }}
      </button>
      <div class="reconcile-footer">
        <button class="secondary" @click="openReconcile">Réconcilier le compte</button>
        <div class="footer-figures">
          <span class="fig"><span class="lbl">Solde réglé</span> <strong>{{ formatMins(clearedBalance) }}</strong></span>
          <span class="op">+</span>
          <span class="fig"><span class="lbl">Non réglées</span> <strong :class="{ negative: unclearedSum !== 0 }">{{ formatMins(unclearedSum) }}</strong></span>
          <span class="op">=</span>
          <span class="fig"><span class="lbl">Solde travail</span> <strong>{{ formatMins(workingBalance) }}</strong></span>
        </div>
      </div>
    </div>

    <!-- AC-3.5 : confirmation de suppression (modale accessible partagée, C4.3) -->
    <AppModal v-if="confirmDelete" title="Supprimer cette transaction ?" @close="confirmDelete = null">
      <p>
        {{ confirmDelete.date }} — {{ confirmDelete.payee || '(sans bénéficiaire)' }} —
        {{ formatMins(viewAmount(confirmDelete)) }}
      </p>
      <div class="modal-actions">
        <button class="secondary" @click="confirmDelete = null">Annuler</button>
        <button @click="doDelete">Supprimer</button>
      </div>
    </AppModal>

    <AppModal v-if="reconcileOpen" :title="`Réconcilier « ${account.name} »`" @close="reconcileOpen = false">
      <p class="muted">
        Saisissez le solde de votre compte tel qu'affiché sur le site de votre banque ou votre relevé papier.
      </p>
      <p class="reconcile-field">
        <label>
          À quelle date souhaitez-vous réconcilier ?
          <input type="date" v-model="reconcileDate" />
        </label>
      </p>
      <p class="reconcile-field">
        <label>
          Quel est le solde de votre compte à cette date ?
          <input type="text" inputmode="decimal" v-model="reconcileText" placeholder="ex. -83657,38" />
        </label>
      </p>
      <p class="muted">
        Votre solde réglé est de {{ formatMins(clearedBalance) }}.
        <button type="button" class="link-btn" @click="reconcileText = minsToInputText(clearedBalance)">Utilisez ce montant.</button>
      </p>
      <div class="modal-actions">
        <button class="secondary" @click="reconcileOpen = false">Annuler</button>
        <button :disabled="!reconcileValid" @click="confirmReconcile">Commencer la réconciliation</button>
      </div>
    </AppModal>

    <!-- Import relevé bancaire LCL : rapport (SPEC §8) -->
    <AppModal v-if="importReportOpen && store.bankReport" title="Import relevé bancaire" @close="importReportOpen = false">
      <div class="import-report">
        <p>
          Période du {{ store.bankReport.period.from }} au {{ store.bankReport.period.to }} —
          {{ store.bankReport.file_transactions }} ligne(s) lues dans le fichier.
        </p>
        <p>
          <strong>{{ store.bankReport.matched.length }}</strong> appariée(s) et réglée(s) ·
          <strong>{{ store.bankReport.created.length }}</strong> créée(s), à classer et non réglée(s) ·
          <strong>{{ store.bankReport.ambiguous.length }}</strong> ambiguë(s).
        </p>
        <p v-if="store.bankReport.bank_id_mismatch" class="warn-text">
          ⚠ L'identifiant bancaire du relevé ne correspond pas à celui du compte — import effectué quand même (contrôle souple).
        </p>
        <div class="modal-actions">
          <button @click="importReportOpen = false">Fermer</button>
        </div>
      </div>
    </AppModal>
  </div>
  <div v-else class="card">Compte introuvable.</div>
</template>

<style>
/* NON scopé volontairement : la moitié des cellules du registre est rendue par des
   composants fils (TransactionRow / DraftRow / SplitEditor) qui ne portent PAS le
   attribut data-v de cette vue ; un <style scoped> ne les atteindrait pas (régression
   densité constatée après l'isolation des lignes, commit 3335d74). Les classes sont
   préfixées (table.register, .register-*, .cols-*, .badge-warn…) sans collision. */
/* SPEC C1/C2 : la vue remplit le canvas ; la grille défile en interne (en-tête sticky). */
.register-view { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; padding: 16px 24px; }
.register-card { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 0; overflow: hidden; margin-bottom: 0; }
.register-toolbar {
  display: flex; gap: 10px; align-items: center; padding: 10px 12px;
  border-bottom: 1px solid var(--glass-border);
  background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur));
}
.register-toolbar .search-input { flex: 1; min-width: 180px; }
.toolbar-spacer { flex: 1; }
.cols-menu { position: relative; }
.menu-scrim { position: fixed; inset: 0; z-index: 10; }
.cols-pop {
  position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 180px;
  background: var(--glass-bg-strong); backdrop-filter: blur(var(--glass-blur));
  border: 1px solid var(--glass-border); border-radius: var(--glass-radius); padding: 10px;
  display: flex; flex-direction: column; gap: 6px; box-shadow: var(--glass-shadow-sm);
}
.cols-pop .check { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--text); }
.register-scroll { flex: 1; min-height: 0; overflow: auto; }
.empty-note { padding: 10px 12px; margin: 0; }

/* SPEC C2 : grille pleine largeur, en-tête sticky, colonnes R/Date figées. */
table.register { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; }
/* SPEC-glass-views : grille quasi opaque (92 %) — aucun backdrop-filter sur les
   lignes/cellules (lisibilité + perf) ; en-tête collant en --glass-bg-strong. */
table.register th, table.register td { border-bottom: 1px solid var(--border); }
table.register td { background: color-mix(in srgb, var(--card) 92%, transparent); }
table.register thead th { position: sticky; top: 0; z-index: 3; background: var(--glass-bg-strong); border-bottom: 1px solid var(--glass-border); }
table.register th.cleared-col, table.register td.cleared-col { position: sticky; left: 0; z-index: 2; background: color-mix(in srgb, var(--card) 92%, transparent); width: 50px; text-align: center; white-space: nowrap; }
table.register th.date-col, table.register td.date-col { position: sticky; left: 50px; z-index: 2; background: color-mix(in srgb, var(--card) 92%, transparent); width: 108px; }
table.register thead th.cleared-col, table.register thead th.date-col { z-index: 4; background: var(--glass-bg-strong); }
table.register tr.draft-row td { background: var(--draft-bg); }
table.register td.nowrap { white-space: nowrap; }
table.register td.editable { cursor: pointer; }
table.register td.editable:hover { background: var(--cell-hover); }
/* Colonnes à texte tronqué avec ellipse (grille type tableur, layout fixed). */
table.register td.editable { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
table.register td > .cell-body { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
table.register thead th { position: sticky; }
table.register th .col-resizer {
  position: absolute; top: 0; right: 0; width: 7px; height: 100%; cursor: col-resize;
}
table.register td.transfer-cell { color: var(--muted); }
table.register input.amount-input { width: 90px; text-align: right; }
table.register td input, table.register td select { max-width: 100%; min-width: 0; }
table.register td.cell-editor { display: flex; gap: 6px; align-items: center; }
/* SPEC C3 AC3.3 : densité compacte. */
table.register.dense th, table.register.dense td { padding: 3px 8px; font-size: 0.85rem; }

.register-footer { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.add-transaction { border-radius: 999px; padding: 6px 14px; font-size: 0.85rem; }
.reconcile-footer {
  display: flex; align-items: center; justify-content: flex-end; gap: 16px; flex-wrap: wrap;
  background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur));
  border: 1px solid var(--glass-border); border-radius: var(--glass-radius); padding: 10px 16px;
}
.footer-figures { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.footer-figures .lbl { color: var(--muted); font-size: 0.8rem; }
.footer-figures .op { color: var(--muted); }

/* --- Import relevé bancaire LCL + fusion manuelle (SPEC §8) --- */
.import-control { display: flex; align-items: center; }
table.register th.merge-col, table.register td.merge-col { width: 30px; text-align: center; }
table.register tr.needs-category td.cleared-col { box-shadow: inset 3px 0 0 var(--warn-text); }
.badge-warn {
  display: inline-block; margin-right: 6px; padding: 1px 7px; border-radius: 999px;
  background: var(--warn-bg); color: var(--warn-text);
  font-size: 0.72rem; font-weight: 600; white-space: nowrap; vertical-align: middle;
}
.merge-btn { border-radius: 999px; padding: 6px 14px; font-size: 0.85rem; }
.reconcile-field { margin: 0 0 8px; }
.reconcile-field label { display: flex; flex-direction: column; gap: 4px; }
.reconcile-field input { max-width: 220px; }
.link-btn {
  background: none; border: none; padding: 0; font: inherit; color: inherit;
  text-decoration: underline; cursor: pointer;
}
.reconciled-lock { display: inline-flex; vertical-align: middle; color: var(--green-band); margin-left: 4px; }
.import-report p { margin: 0 0 8px; }
.warn-text { color: var(--warn-text, #b45309); font-weight: 600; }
</style>