<script setup lang="ts">
/** Icônes inline (CR-2 FR-12) — trait currentColor, aucune dépendance. */
type IconName = 'edit' | 'trash' | 'carry' | 'wallet' | 'chart' | 'target' | 'grid';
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