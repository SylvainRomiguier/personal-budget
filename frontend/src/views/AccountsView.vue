<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import IconAction from '../components/IconAction.vue';
import { formatMins, parseAmountInput } from '../utils/money.js';

const store = useBudgetStore();
onMounted(() => { void store.init(); });

// --- comptes ---
const newAccountName = ref('');
const newAccountBalance = ref('0');
const renamingAccount = ref<string | null>(null);
const renameAccountText = ref('');

async function addAccount(): Promise<void> {
  if (!newAccountName.value.trim()) return;
  const mins = parseAmountInput(newAccountBalance.value) ?? 0;
  try {
    await store.createAccount(newAccountName.value.trim(), mins);
    newAccountName.value = '';
    newAccountBalance.value = '0';
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

function startRenameAccount(id: string, name: string): void {
  renamingAccount.value = id;
  renameAccountText.value = name;
}

async function confirmRenameAccount(id: string): Promise<void> {
  if (!renameAccountText.value.trim()) return;
  try {
    await store.updateAccount(id, { name: renameAccountText.value.trim() });
  } finally {
    renamingAccount.value = null;
  }
}

async function closeAccount(id: string): Promise<void> {
  try {
    await store.closeAccount(id);
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

// --- groupes & enveloppes ---
const newGroupName = ref('');
const newCategoryNames = ref<Record<string, string>>({});
const renamingCategory = ref<string | null>(null);
const renameCategoryText = ref('');
const renamingGroup = ref<string | null>(null);
const renameGroupText = ref('');

async function addGroup(): Promise<void> {
  if (!newGroupName.value.trim()) return;
  try {
    await store.createGroup(newGroupName.value.trim());
    newGroupName.value = '';
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

async function addCategory(groupId: string): Promise<void> {
  const name = (newCategoryNames.value[groupId] ?? '').trim();
  if (!name) return;
  try {
    await store.createCategory(groupId, name);
    newCategoryNames.value = { ...newCategoryNames.value, [groupId]: '' };
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

function startRenameCategory(id: string, name: string): void {
  renamingCategory.value = id;
  renameCategoryText.value = name;
}

async function confirmRenameCategory(id: string): Promise<void> {
  if (!renameCategoryText.value.trim()) return;
  try {
    await store.renameCategory(id, renameCategoryText.value.trim());
  } finally {
    renamingCategory.value = null;
  }
}

async function removeCategory(id: string): Promise<void> {
  try {
    await store.deleteCategory(id);
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

async function removeGroup(id: string): Promise<void> {
  try {
    await store.deleteGroup(id);
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

function startRenameGroup(id: string, name: string): void {
  renamingGroup.value = id;
  renameGroupText.value = name;
}

async function confirmRenameGroup(id: string): Promise<void> {
  if (!renameGroupText.value.trim()) return;
  try {
    await store.renameGroup(id, renameGroupText.value.trim());
  } finally {
    renamingGroup.value = null;
  }
}
</script>

<template>
  <section>
    <h1>Comptes &amp; enveloppes</h1>
    <div v-if="store.error" class="alert error" role="alert">{{ store.error }}</div>

    <div class="card card--teal">
      <div class="section-head">
        <span class="icon-badge ib-teal"><IconAction name="wallet" :size="16" /></span>
        <h2>Comptes</h2>
        <p class="sub">Comptes bancaires et soldes</p>
      </div>
      <form class="form-row" @submit.prevent="addAccount">
        <div>
          <label for="acc-name">Nom du compte</label>
          <input id="acc-name" type="text" v-model="newAccountName" placeholder="Ex. Compte courant" required />
        </div>
        <div>
          <label for="acc-balance">Solde initial (€)</label>
          <input id="acc-balance" class="num" type="text" inputmode="decimal" v-model="newAccountBalance" />
        </div>
        <div>
          <button type="submit">Ajouter</button>
        </div>
      </form>
      <p v-if="store.accounts.length === 0" class="muted">Aucun compte.</p>
      <table v-else class="banded banded-teal">
        <thead>
          <tr><th>Nom</th><th class="num">Solde initial</th><th>État</th><th>Actions</th></tr>
        </thead>
        <tbody>
          <tr v-for="a in store.accounts" :key="a.id">
            <td>
              <template v-if="renamingAccount === a.id">
                <input type="text" v-model="renameAccountText" @keyup.enter="confirmRenameAccount(a.id)" aria-label="Nouveau nom" />
                <button type="button" @click="confirmRenameAccount(a.id)">OK</button>
              </template>
              <template v-else>{{ a.name }}</template>
            </td>
            <td class="num">{{ formatMins(a.opening_balance_mins) }}</td>
            <td>
              <span v-if="a.closed_at" class="badge">clôturé</span>
              <span v-else class="badge">actif</span>
            </td>
            <td>
              <button v-if="!a.closed_at" type="button" class="secondary" @click="startRenameAccount(a.id, a.name)">Renommer</button>
              <button v-if="!a.closed_at" type="button" class="danger" @click="closeAccount(a.id)">Clôturer</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card card--teal">
      <div class="section-head">
        <span class="icon-badge ib-teal"><IconAction name="grid" :size="16" /></span>
        <h2>Groupes d'enveloppes</h2>
        <p class="sub">Groupes et enveloppes du budget</p>
      </div>
      <form class="form-row" @submit.prevent="addGroup">
        <div>
          <label for="grp-name">Nom du groupe</label>
          <input id="grp-name" type="text" v-model="newGroupName" placeholder="Ex. Vie courante" required />
        </div>
        <div>
          <button type="submit">Ajouter</button>
        </div>
      </form>
      <p v-if="store.groups.length === 0" class="muted">Aucun groupe.</p>
      <div v-for="g in store.groups" :key="g.id" style="margin-top: 12px">
        <h3 style="margin: 8px 0">
          <template v-if="renamingGroup === g.id">
            <input type="text" v-model="renameGroupText" @keyup.enter="confirmRenameGroup(g.id)" :aria-label="`Nouveau nom du groupe`" />
            <button type="button" @click="confirmRenameGroup(g.id)">OK</button>
          </template>
          <template v-else>
            {{ g.name }}
            <button type="button" class="secondary" @click="startRenameGroup(g.id, g.name)">Renommer</button>
          </template>
          <button type="button" class="danger" @click="removeGroup(g.id)">Supprimer le groupe</button>
        </h3>
        <form class="form-row" @submit.prevent="addCategory(g.id)">
          <div>
            <label :for="`cat-${g.id}`">Nouvelle enveloppe</label>
            <input :id="`cat-${g.id}`" type="text" :value="newCategoryNames[g.id] ?? ''" @input="newCategoryNames[g.id] = ($event.target as HTMLInputElement).value" placeholder="Ex. Courses" />
          </div>
          <div>
            <button type="submit">Ajouter</button>
          </div>
        </form>
        <p v-if="store.categories.filter((c) => c.group_id === g.id).length === 0" class="muted">Aucune enveloppe.</p>
        <ul v-else>
          <li v-for="c in store.categories.filter((c) => c.group_id === g.id)" :key="c.id" style="margin: 4px 0">
            <template v-if="renamingCategory === c.id">
              <input type="text" v-model="renameCategoryText" @keyup.enter="confirmRenameCategory(c.id)" :aria-label="`Nouveau nom pour ${c.name}`" />
              <button type="button" @click="confirmRenameCategory(c.id)">OK</button>
            </template>
            <template v-else>
              {{ c.name }}
              <button type="button" class="secondary" @click="startRenameCategory(c.id, c.name)">Renommer</button>
              <button type="button" class="danger" @click="removeCategory(c.id)">Supprimer</button>
            </template>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>