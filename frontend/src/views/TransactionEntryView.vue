<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { parseAmountInput } from '../utils/money.js';
import { currentDateKey } from '../utils/dates.js';
import type { TransactionType } from '../api/types.js';

const store = useBudgetStore();
onMounted(() => { void store.init(); });

const type = ref<TransactionType>('expense');
const accountId = ref('');
const categoryId = ref('');
const transferAccountId = ref('');
const date = ref(currentDateKey());
const amountText = ref('');
const note = ref('');
const payee = ref('');
const formError = ref<string | null>(null);
const saved = ref(false);

const amountMins = computed(() => parseAmountInput(amountText.value));

function onTypeChange(t: TransactionType): void {
  type.value = t;
  formError.value = null;
}

async function submit(): Promise<void> {
  formError.value = null;
  saved.value = false;

  if (!accountId.value) { formError.value = 'Choisissez un compte.'; return; }
  const mins = amountMins.value;
  if (mins === null || mins <= 0) { formError.value = 'Saisissez un montant valide (ex. 12,34).'; return; }
  if (type.value === 'expense' && !categoryId.value) { formError.value = 'Une dépense doit être affectée à une enveloppe.'; return; }
  if (type.value === 'transfer') {
    if (!transferAccountId.value) { formError.value = 'Un transfert nécessite un compte destination.'; return; }
    if (transferAccountId.value === accountId.value) { formError.value = 'Le compte destination doit être différent du compte source.'; return; }
  }

  try {
    await store.addTransaction({
      account_id: accountId.value,
      category_id: type.value === 'expense' ? categoryId.value : null,
      transfer_account_id: type.value === 'transfer' ? transferAccountId.value : null,
      date: date.value,
      amount_mins: mins, // grandeur positive ; le backend applique la convention de signe
      type: type.value,
      note: note.value || null,
      payee: payee.value || null,
    });
    saved.value = true;
    amountText.value = '';
    note.value = '';
    payee.value = '';
  } catch (e) {
    formError.value = e instanceof Error ? e.message : String(e);
  }
}
</script>

<template>
  <section>
    <h1>Saisie de transaction</h1>
    <div v-if="formError" class="alert error" role="alert">{{ formError }}</div>
    <div v-if="saved" class="alert info" role="status">Transaction enregistrée ✓</div>

    <form class="card card--green" @submit.prevent="submit">
      <fieldset style="border:0; padding:0; margin:0">
        <legend class="muted" style="font-size:0.85rem">Type</legend>
        <label style="display:inline-flex; align-items:center; gap:6px; margin-right:16px">
          <input type="radio" value="expense" :checked="type === 'expense'" @change="onTypeChange('expense')" /> Dépense
        </label>
        <label style="display:inline-flex; align-items:center; gap:6px; margin-right:16px">
          <input type="radio" value="income" :checked="type === 'income'" @change="onTypeChange('income')" /> Revenu
        </label>
        <label style="display:inline-flex; align-items:center; gap:6px">
          <input type="radio" value="transfer" :checked="type === 'transfer'" @change="onTypeChange('transfer')" /> Transfert
        </label>
      </fieldset>

      <div class="form-row">
        <div>
          <label for="tx-account">Compte</label>
          <select id="tx-account" v-model="accountId" required>
            <option value="" disabled>— choisir —</option>
            <option v-for="a in store.openAccounts" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
        </div>
        <div>
          <label for="tx-date">Date</label>
          <input id="tx-date" type="date" v-model="date" required />
        </div>
        <div>
          <label for="tx-amount">Montant (€)</label>
          <input id="tx-amount" class="num" type="text" inputmode="decimal" v-model="amountText" placeholder="12,34" required />
        </div>
      </div>

      <div class="form-row">
        <div v-if="type === 'expense'">
          <label for="tx-category">Enveloppe</label>
          <select id="tx-category" v-model="categoryId" required>
            <option value="" disabled>— choisir —</option>
            <optgroup v-for="g in store.groups" :key="g.id" :label="g.name">
              <option v-for="c in store.categories.filter((c) => c.group_id === g.id)" :key="c.id" :value="c.id">{{ c.name }}</option>
            </optgroup>
          </select>
        </div>
        <div v-if="type === 'transfer'">
          <label for="tx-target">Compte destination</label>
          <select id="tx-target" v-model="transferAccountId" required>
            <option value="" disabled>— choisir —</option>
            <option v-for="a in store.openAccounts.filter((a) => a.id !== accountId)" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select>
        </div>
        <div style="flex:1">
          <label for="tx-payee">Bénéficiaire</label>
          <input id="tx-payee" type="text" v-model="payee" placeholder="Facultatif" />
          <label for="tx-note">Note</label>
          <input id="tx-note" type="text" v-model="note" placeholder="Facultatif" />
        </div>
      </div>

      <p v-if="type === 'income'" class="muted" style="margin-top:10px">
        Le revenu augmente le Ready to Assign du mois — il n'est pas affecté à une enveloppe.
      </p>

      <p style="margin-top:12px">
        <button type="submit" :disabled="store.openAccounts.length === 0">Enregistrer</button>
      </p>
      <p v-if="store.openAccounts.length === 0" class="muted">
        Créez d'abord un compte dans « Comptes &amp; enveloppes ».
      </p>
    </form>
  </section>
</template>