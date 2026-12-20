<script setup lang="ts">
/**
 * U3 — barre latérale YNAB4 : remplace la nav horizontale par un rail bleu avec
 * sections « Comptes du budget / hors budget / clôturés », totaux, et ajout de compte.
 */
import { computed, ref } from 'vue';
import { useBudgetStore } from '../stores/budget.js';
import { useThemeStore } from '../stores/theme.js';
import AppModal from './AppModal.vue';
import IconAction from './IconAction.vue';
import { accountBalanceMins } from '../utils/balance.js';
import { formatMins } from '../utils/money.js';
import type { Account } from '../api/types.js';

const store = useBudgetStore();
const theme = useThemeStore();

interface Section {
  key: string;
  label: string;
  accounts: Account[];
  total: number;
}

const collapsed = ref<Record<string, boolean>>({ closed: true });

function balanceOf(a: Account): number {
  return accountBalanceMins(a, store.transactions);
}

const sections = computed<Section[]>(() => {
  const all = store.allAccounts;
  const open = all.filter((a) => a.closed_at === null);
  return [
    { key: 'on', label: 'Comptes du budget', accounts: open.filter((a) => a.on_budget), total: 0 },
    { key: 'off', label: 'Comptes hors budget', accounts: open.filter((a) => !a.on_budget), total: 0 },
    { key: 'closed', label: 'Comptes clôturés', accounts: all.filter((a) => a.closed_at !== null), total: 0 },
  ].map((s) => ({ ...s, total: s.accounts.reduce((sum, a) => sum + balanceOf(a), 0) })) as Section[];
});

const allTotal = computed(() => store.allAccounts.reduce((sum, a) => sum + balanceOf(a), 0));

function toggle(key: string): void {
  collapsed.value[key] = !collapsed.value[key];
}

// --- ajout de compte (modale minimaliste) ---
const showAdd = ref(false);
const newName = ref('');
async function submitAdd(): Promise<void> {
  const name = newName.value.trim();
  if (!name) return;
  await store.createAccount(name);
  newName.value = '';
  showAdd.value = false;
}
</script>

<template>
  <aside class="sidebar">
    <div class="sidebar-brand">
      <span class="brand">Personal Budget</span>
    </div>
    <nav class="sidebar-nav">
      <RouterLink to="/">Tableau de bord</RouterLink>
      <RouterLink to="/budget">Budget mensuel</RouterLink>
      <RouterLink to="/comptes">Comptes &amp; enveloppes</RouterLink>
      <RouterLink to="/rapport">Rapport</RouterLink>
    </nav>

    <div class="sidebar-total">
      <span class="lbl">Tous les comptes</span>
      <span class="val">{{ formatMins(allTotal) }}</span>
    </div>

    <section v-for="s in sections" :key="s.key" class="sidebar-section">
      <button class="section-head-btn" :aria-expanded="!collapsed[s.key]" @click="toggle(s.key)">
        <span class="caret">{{ collapsed[s.key] ? '▶' : '▼' }}</span>
        <span class="lbl">{{ s.label }}</span>
        <span class="val">{{ formatMins(s.total) }}</span>
      </button>
      <ul v-if="!collapsed[s.key]" class="account-list">
        <li v-for="a in s.accounts" :key="a.id">
          <RouterLink :to="`/compte/${a.id}`" class="account-link">
            <span class="name">{{ a.name }}</span>
            <span class="val" :class="{ negative: balanceOf(a) < 0 }">{{ formatMins(balanceOf(a)) }}</span>
          </RouterLink>
        </li>
        <li v-if="s.accounts.length === 0" class="empty">Aucun compte</li>
      </ul>
    </section>

    <button class="add-account" @click="showAdd = true">+ Ajouter un compte</button>

    <div class="sidebar-footer">
      <button
        type="button"
        class="theme-toggle"
        :aria-pressed="theme.theme === 'dark'"
        :title="theme.theme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'"
        @click="theme.toggle()"
      >
        <IconAction :name="theme.theme === 'dark' ? 'sun' : 'moon'" :size="16" />
        <span>{{ theme.theme === 'dark' ? 'Thème clair' : 'Thème sombre' }}</span>
      </button>
    </div>

    <AppModal v-if="showAdd" title="Ajouter un compte" @close="showAdd = false">
      <label>Nom du compte</label>
      <input v-model="newName" @keyup.enter="submitAdd" placeholder="Nom" />
      <div class="modal-actions">
        <button class="secondary" @click="showAdd = false">Annuler</button>
        <button @click="submitAdd">Ajouter</button>
      </div>
    </AppModal>
  </aside>
</template>

<style scoped>
.sidebar {
  width: 260px;
  flex: none;
  background: var(--sidebar-bg);
  color: var(--on-band);
  display: flex;
  flex-direction: column;
  padding: 12px 0;
  overflow-y: auto;
}
.sidebar-brand { padding: 4px 16px 12px; }
.sidebar-brand .brand { color: var(--on-band); font-size: 1.05rem; }
.sidebar-nav { display: flex; flex-direction: column; padding: 0 8px 8px; border-bottom: 1px solid rgb(255 255 255 / 25%); }
.sidebar-nav a {
  color: var(--rail-text); text-decoration: none; padding: 6px 10px; border-radius: 6px; font-size: 0.9rem;
}
.sidebar-nav a:hover { background: rgb(255 255 255 / 12%); }
.sidebar-nav a.router-link-active { background: rgb(255 255 255 / 22%); color: #fff; }
.sidebar-total {
  display: flex; justify-content: space-between; align-items: baseline;
  padding: 10px 16px 6px; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.03em;
  color: var(--rail-muted);
}
.sidebar-section { padding: 2px 8px; }
.section-head-btn {
  width: 100%; display: flex; align-items: center; gap: 6px; background: transparent; color: #fff;
  padding: 6px 8px; border-radius: 6px; font-size: 0.82rem; font-weight: 700; text-transform: uppercase;
  letter-spacing: 0.02em; cursor: pointer;
}
.section-head-btn:hover { background: rgb(255 255 255 / 12%); }
.section-head-btn .caret { font-size: 0.6rem; }
.section-head-btn .lbl { flex: 1; text-align: left; }
.section-head-btn .val { font-weight: 400; font-variant-numeric: tabular-nums; color: var(--rail-dim); }
.account-list { list-style: none; margin: 0; padding: 0 0 6px; }
.account-link {
  display: flex; justify-content: space-between; gap: 8px; align-items: baseline;
  color: var(--rail-text); text-decoration: none; padding: 5px 10px 5px 22px; border-radius: 6px; font-size: 0.88rem;
}
.account-link:hover { background: rgb(255 255 255 / 12%); }
.account-link.router-link-active { background: rgb(255 255 255 / 22%); color: #fff; }
.account-link .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.account-link .val { font-variant-numeric: tabular-nums; flex: none; }
.account-link .val.negative { color: var(--rail-negative); }
.empty { color: var(--rail-empty); font-size: 0.8rem; padding: 4px 22px; list-style: none; }
.add-account {
  margin: 10px 16px; align-self: flex-start; background: rgb(255 255 255 / 18%); color: var(--on-band);
  border-radius: 999px; padding: 6px 14px; font-size: 0.85rem;
}
.add-account:hover { background: rgb(255 255 255 / 30%); }
/* SPEC C6 : bascule de thème en pied de rail. */
.sidebar-footer { margin-top: auto; padding: 10px 16px 4px; border-top: 1px solid rgb(255 255 255 / 25%); }
.theme-toggle {
  display: inline-flex; align-items: center; gap: 8px; background: transparent; color: var(--rail-text);
  border: 0; padding: 6px 8px; border-radius: 6px; font-size: 0.85rem; cursor: pointer;
}
.theme-toggle:hover { background: rgb(255 255 255 / 12%); color: var(--on-band); }
</style>