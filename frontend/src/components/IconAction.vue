<script setup lang="ts">
/** Icônes inline (CR-2 FR-12) — trait currentColor, aucune dépendance. */
type IconName = 'edit' | 'trash' | 'carry' | 'wallet' | 'chart' | 'target' | 'grid' | 'plus' | 'archive' | 'check' | 'sort' | 'chevron' | 'sun' | 'moon' | 'warn' | 'lock';
const props = withDefaults(defineProps<{ name: IconName; size?: number }>(), { size: 16 });

const PATHS: Record<IconName, string[]> = {
  edit: ['M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z'],
  trash: [
    'M3 6h18',
    'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
    'M10 11v6',
    'M14 11v6',
  ],
  carry: ['M1 4v6h6', 'M3.51 15a9 9 0 1 0 2.13-9.36L1 10'],
  // CR-3 FR-14 : icônes décoratives du passe design « Pastel Planner » (aria-hidden, trait currentColor).
  wallet: ['M2 5h20v14H2z', 'M2 10h20'],
  chart: ['M18 20V10', 'M12 20V4', 'M6 20v-6'],
  target: ['M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M12 12m-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0', 'M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0-2 0'],
  grid: ['M3 3h18v18H3z', 'M3 9h18', 'M3 15h18', 'M9 3v18'],
  // CR-4 FR-15 : icônes de la page « Comptes & enveloppes ».
  plus: ['M12 5v14', 'M5 12h14'],
  check: ['M20 6L9 17l-5-5'],
  archive: ['M3 4h18v4H3z', 'M5 8v12h14V8', 'M10 12h4'],
  // CR-5 FR-16 : glyphe de tri et chevron de repli de groupe.
  sort: ['M7 4v16', 'M3 8l4-4 4 4', 'M17 20V4', 'M13 16l4 4 4-4'],
  chevron: ['M6 9l6 6 6-6'],
  // SPEC C6 : bascule de thème clair/sombre.
  sun: ['M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8', 'M12 1v2', 'M12 21v2', 'M4.22 4.22l1.42 1.42', 'M18.36 18.36l1.42 1.42', 'M1 12h2', 'M21 12h2', 'M4.22 19.78l1.42-1.42', 'M18.36 5.64l1.42-1.42'],
  moon: ['M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'],
  // Avertissement « à classer » (dépense sans enveloppe sur compte du budget) : triangle + point d'exclamation.
  warn: ['M12 3 22 20H2z', 'M12 10v4', 'M12 17h.01'],
  // Cadenas « réconciliée » (SPEC.md v3.0) : anse + corps.
  lock: ['M6 11V7a6 6 0 0 1 12 0v4', 'M5 11h14v10H5z'],
};
</script>

<template>
  <svg
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-for="(d, i) in PATHS[props.name]" :key="i" :d="d" />
  </svg>
</template>