<script setup lang="ts">
/**
 * SPEC C4.4 — alertes globales dismissibles (store.error / store.info), rendues
 * de la même façon dans toutes les vues.
 */
import { useBudgetStore } from '../stores/budget.js';

const store = useBudgetStore();
</script>

<template>
  <div v-if="store.error" class="alert error" role="alert">
    <span class="alert-text">{{ store.error }}</span>
    <button type="button" class="icon-btn alert-dismiss" aria-label="Fermer l'alerte" title="Fermer" @click="store.error = null">×</button>
  </div>
  <div v-if="store.info" class="alert info" role="status">
    <span class="alert-text">{{ store.info }}</span>
    <button type="button" class="icon-btn alert-dismiss" aria-label="Fermer la notification" title="Fermer" @click="store.info = null">×</button>
  </div>
</template>

<style scoped>
.alert { display: flex; align-items: center; gap: 8px; }
.alert-text { flex: 1; }
.alert-dismiss { font-size: 1.1rem; line-height: 1; color: inherit; }
</style>