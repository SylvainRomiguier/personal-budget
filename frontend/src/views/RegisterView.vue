<script setup lang="ts">
/**
 * U5 — registre d'un compte (/compte/:id), chrome YNAB4 :
 * colonne « réglée » (bascule cleared), colonnes Débit/Crédit, pied de page
 * « Solde réglé + Non réglées = Solde travail » + bouton de réconciliation.
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useBudgetStore } from '../stores/budget.js';
import { accountBalanceMins } from '../utils/balance.js';
import { formatMins } from '../utils/money.js';
import type { Transaction } from '../api/types.js';

const route = useRoute();
const store = useBudgetStore();

const accountId = computed(() => String(route.params.id ?? ''));
const account = computed(() => store.allAccounts.find((a) => a.id === accountId.value));
const workingBalance = computed(() => (account.value ? accountBalanceMins(account.value, store.transactions) : 0));

const rows = computed(() =>
  store.transactions
    .filter((t) => t.account_id === accountId.value)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
);

function contribution(t: Transaction): number {
  if (t.type === 'transfer') {
    if (t.account_id === accountId.value) return -t.amount_mins;
    if (t.transfer_account_id === accountId.value) return t.amount_mins;
    return 0;
  }
  return t.account_id === accountId.value ? t.amount_mins : 0;
}

const clearedSum = computed(() => rows.value.reduce((s, t) => s + (t.cleared ? contribution(t) : 0), 0));
const unclearedSum = computed(() => rows.value.reduce((s, t) => s + (t.cleared ? 0 : contribution(t)), 0));
const opening = computed(() => account.value?.opening_balance_mins ?? 0);
const clearedBalance = computed(() => opening.value + clearedSum.value);

function categoryName(id: string | null): string {
  if (!id) return '';
  return store.categories.find((c) => c.id === id)?.name ?? '';
}

async function toggleCleared(t: Transaction): Promise<void> {
  try {
    await store.updateTransaction(t.id, { cleared: !t.cleared });
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

// --- réconciliation : marque toutes les transactions non réglées comme réglées ---
const reconcileOpen = ref(false);
async function confirmReconcile(): Promise<void> {
  const uncleared = rows.value.filter((t) => !t.cleared);
  for (const t of uncleared) {
    await store.updateTransaction(t.id, { cleared: true });
  }
  store.info = uncleared.length
    ? `${uncleared.length} transaction(s) marquée(s) réglée(s)`
    : 'Aucune transaction non réglée';
  reconcileOpen.value = false;
}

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

    <div class="card register-card">
      <table class="register">
        <thead>
          <tr>
            <th class="cleared-col" title="Réglée">R</th>
            <th>Date</th>
            <th>Bénéficiaire</th>
            <th>Enveloppe</th>
            <th>Note</th>
            <th class="num">Débit</th>
            <th class="num">Crédit</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in rows" :key="t.id" :class="{ uncleared: !t.cleared }">
            <td class="cleared-col">
              <input
                type="checkbox"
                :checked="t.cleared"
                :aria-label="`Marquer ${t.date} ${t.payee ?? ''} comme réglée`"
                @change="toggleCleared(t)"
              />
            </td>
            <td class="nowrap">{{ t.date }}</td>
            <td>{{ t.payee ?? '' }}</td>
            <td>{{ categoryName(t.category_id) }}</td>
            <td>{{ t.note ?? '' }}</td>
            <td class="num" :class="{ negative: t.amount_mins < 0 }">{{ t.amount_mins < 0 ? formatMins(-t.amount_mins) : '' }}</td>
            <td class="num positive">{{ t.amount_mins > 0 ? formatMins(t.amount_mins) : '' }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="reconcile-footer">
      <button class="secondary" @click="reconcileOpen = true">Réconcilier le compte</button>
      <div class="footer-figures">
        <span class="fig"><span class="lbl">Solde réglé</span> <strong>{{ formatMins(clearedBalance) }}</strong></span>
        <span class="op">+</span>
        <span class="fig"><span class="lbl">Non réglées</span> <strong :class="{ negative: unclearedSum !== 0 }">{{ formatMins(unclearedSum) }}</strong></span>
        <span class="op">=</span>
        <span class="fig"><span class="lbl">Solde travail</span> <strong>{{ formatMins(workingBalance) }}</strong></span>
      </div>
    </div>

    <div v-if="reconcileOpen" class="modal-backdrop" @click.self="reconcileOpen = false">
      <div class="modal">
        <h2>Réconcilier « {{ account.name }} » ?</h2>
        <p>
          Marquer toutes les transactions non réglées ({{ formatMins(unclearedSum) }}) comme réglées.
          Solde réglé après : {{ formatMins(clearedBalance + unclearedSum) }}.
        </p>
        <div class="modal-actions">
          <button class="secondary" @click="reconcileOpen = false">Annuler</button>
          <button @click="confirmReconcile">Réconcilier</button>
        </div>
      </div>
    </div>
  </div>
  <div v-else class="card">Compte introuvable.</div>
</template>

<style scoped>
.register-view { display: flex; flex-direction: column; gap: 12px; }
.register-card { padding: 0; overflow: auto; max-height: 60vh; }
table.register th.cleared-col,
table.register td.cleared-col { width: 34px; text-align: center; }
table.register td.nowrap { white-space: nowrap; }
table.register tr.uncleared td { background: #fff7f6; }
.reconcile-footer {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 10px 16px;
}
.footer-figures { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.footer-figures .lbl { color: var(--muted); font-size: 0.8rem; }
.footer-figures .op { color: var(--muted); }
</style>