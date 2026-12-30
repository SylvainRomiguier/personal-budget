<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import IconAction from '../components/IconAction.vue';
import AppAlerts from '../components/AppAlerts.vue';
import { formatMins, parseAmountInput } from '../utils/money.js';

const store = useBudgetStore();
onMounted(() => { void store.init(); });

// --- comptes ---
const newAccountName = ref('');
const newAccountBalance = ref('0');
const newAccountBankId = ref('');
const renamingAccount = ref<string | null>(null);
const renameAccountText = ref('');
const editingBankId = ref<string | null>(null);
const bankIdText = ref('');

async function addAccount(): Promise<void> {
  if (!newAccountName.value.trim()) return;
  const mins = parseAmountInput(newAccountBalance.value) ?? 0;
  try {
    await store.createAccount(newAccountName.value.trim(), mins, newAccountBankId.value.trim() || null);
    newAccountName.value = '';
    newAccountBalance.value = '0';
    newAccountBankId.value = '';
  } catch (e) {
    store.error = e instanceof Error ? e.message : String(e);
  }
}

function startEditBankId(id: string, bankId: string | null | undefined): void {
  editingBankId.value = id;
  bankIdText.value = bankId ?? '';
}

async function confirmEditBankId(id: string): Promise<void> {
  try {
    await store.updateAccount(id, { bank_id: bankIdText.value.trim() || null });
  } finally {
    editingBankId.value = null;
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

function envelopesOf(groupId: string) {
  return store.categories.filter((c) => c.group_id === groupId);
}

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
    <AppAlerts />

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
          <input id="acc-balance" class="num" type="text" inputmode="decimal" v-model="newAccountBalance" placeholder="0" />
        </div>
        <div>
          <label for="acc-bank-id">Identifiant bancaire (facultatif)</label>
          <input id="acc-bank-id" type="text" v-model="newAccountBankId" placeholder="IBAN / RIB — valide les imports de relevé" />
        </div>
        <div>
          <button type="submit" class="icon-btn" aria-label="Ajouter un compte" title="Ajouter un compte">
            <IconAction name="plus" :size="18" />
          </button>
        </div>
      </form>
      <p v-if="store.accounts.length === 0" class="muted">Aucun compte.</p>
      <table v-else class="banded banded-teal">
        <thead>
          <tr><th>Nom</th><th>Identifiant bancaire</th><th class="num">Solde initial</th><th>État</th><th class="actions-col">Actions</th></tr>
        </thead>
        <tbody>
          <tr v-for="a in store.accounts" :key="a.id">
            <td>
              <template v-if="renamingAccount === a.id">
                <input type="text" v-model="renameAccountText" @keyup.enter="confirmRenameAccount(a.id)" aria-label="Nouveau nom" />
                <button type="button" class="icon-btn" aria-label="Valider le nouveau nom" title="Valider le nouveau nom" @click="confirmRenameAccount(a.id)">
                  <IconAction name="check" />
                </button>
              </template>
              <template v-else>{{ a.name }}</template>
            </td>
            <td>
              <template v-if="editingBankId === a.id">
                <input type="text" v-model="bankIdText" @keyup.enter="confirmEditBankId(a.id)" @keyup.esc="editingBankId = null" aria-label="Identifiant bancaire" />
                <button type="button" class="icon-btn" aria-label="Valider l'identifiant bancaire" title="Valider" @click="confirmEditBankId(a.id)">
                  <IconAction name="check" />
                </button>
              </template>
              <template v-else>
                <span v-if="!a.closed_at" class="bank-id-edit" title="Modifier l'identifiant bancaire" @click="startEditBankId(a.id, a.bank_id)">{{ a.bank_id || '—' }}</span>
                <span v-else class="muted">{{ a.bank_id || '—' }}</span>
              </template>
            </td>
            <td class="num">{{ formatMins(a.opening_balance_mins) }}</td>
            <td>
              <span v-if="a.closed_at" class="badge">clôturé</span>
              <span v-else class="badge">actif</span>
            </td>
            <td class="actions-col">
              <button v-if="!a.closed_at" type="button" class="icon-btn" :aria-label="`Renommer le compte ${a.name}`" title="Renommer le compte" @click="startRenameAccount(a.id, a.name)">
                <IconAction name="edit" />
              </button>
              <button v-if="!a.closed_at" type="button" class="icon-btn danger" :aria-label="`Clôturer le compte ${a.name}`" title="Clôturer le compte" @click="closeAccount(a.id)">
                <IconAction name="archive" />
              </button>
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
          <button type="submit" class="icon-btn" aria-label="Ajouter un groupe" title="Ajouter un groupe">
            <IconAction name="plus" :size="18" />
          </button>
        </div>
      </form>
      <p v-if="store.groups.length === 0" class="muted">Aucun groupe.</p>
      <div v-for="g in store.groups" :key="g.id" class="group-block">
        <div class="section-head">
          <span class="icon-badge ib-teal"><IconAction name="grid" :size="14" /></span>
          <h2 v-if="renamingGroup !== g.id" class="keep-case">{{ g.name }}</h2>
          <template v-else>
            <input type="text" v-model="renameGroupText" @keyup.enter="confirmRenameGroup(g.id)" :aria-label="`Nouveau nom du groupe`" />
            <button type="button" class="icon-btn" aria-label="Valider le nouveau nom" title="Valider le nouveau nom" @click="confirmRenameGroup(g.id)">
              <IconAction name="check" />
            </button>
          </template>
          <span class="badge">{{ envelopesOf(g.id).length }} enveloppe{{ envelopesOf(g.id).length > 1 ? 's' : '' }}</span>
          <span class="head-actions">
            <button v-if="renamingGroup !== g.id" type="button" class="icon-btn" :aria-label="`Renommer le groupe ${g.name}`" title="Renommer le groupe" @click="startRenameGroup(g.id, g.name)">
              <IconAction name="edit" />
            </button>
            <button type="button" class="icon-btn danger" :aria-label="`Supprimer le groupe ${g.name}`" title="Supprimer le groupe" @click="removeGroup(g.id)">
              <IconAction name="trash" />
            </button>
          </span>
        </div>
        <form class="form-row" @submit.prevent="addCategory(g.id)">
          <div>
            <label :for="`cat-${g.id}`">Nouvelle enveloppe</label>
            <input :id="`cat-${g.id}`" type="text" :value="newCategoryNames[g.id] ?? ''" @input="newCategoryNames[g.id] = ($event.target as HTMLInputElement).value" placeholder="Ex. Courses" />
          </div>
          <div>
            <button type="submit" class="icon-btn" :aria-label="`Ajouter une enveloppe à ${g.name}`" :title="`Ajouter une enveloppe à ${g.name}`">
              <IconAction name="plus" :size="18" />
            </button>
          </div>
        </form>
        <p v-if="envelopesOf(g.id).length === 0" class="muted">Aucune enveloppe.</p>
        <table v-else class="banded banded-teal">
          <thead>
            <tr><th>Enveloppe</th><th class="actions-col">Actions</th></tr>
          </thead>
          <tbody>
            <tr v-for="c in envelopesOf(g.id)" :key="c.id">
              <td>
                <template v-if="renamingCategory === c.id">
                  <input type="text" v-model="renameCategoryText" @keyup.enter="confirmRenameCategory(c.id)" :aria-label="`Nouveau nom pour ${c.name}`" />
                  <button type="button" class="icon-btn" aria-label="Valider le nouveau nom" title="Valider le nouveau nom" @click="confirmRenameCategory(c.id)">
                    <IconAction name="check" />
                  </button>
                </template>
                <template v-else>{{ c.name }}</template>
              </td>
              <td class="actions-col">
                <button type="button" class="icon-btn" :aria-label="`Renommer l'enveloppe ${c.name}`" title="Renommer l'enveloppe" @click="startRenameCategory(c.id, c.name)">
                  <IconAction name="edit" />
                </button>
                <button type="button" class="icon-btn danger" :aria-label="`Supprimer l'enveloppe ${c.name}`" title="Supprimer l'enveloppe" @click="removeCategory(c.id)">
                  <IconAction name="trash" />
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>

<style scoped>
/* SPEC-glass-views : carte glass (override scopé — la teinte card--teal globale
   écraserait le fond verre de .card par ordre d'apparition). */
.card {
  background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur));
  border: 1px solid var(--glass-border); border-radius: var(--glass-radius-lg);
  box-shadow: var(--glass-shadow-sm);
}
.bank-id-edit { cursor: pointer; }
.bank-id-edit:hover { text-decoration: underline dotted; }
</style>