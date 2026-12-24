<script setup lang="ts">
/**
 * Chart « Valeur nette » façon YNAB4 : barres groupées mensuelles (Dettes rouge,
 * Actifs bleu clair) + ligne Valeur nette avec aire jaune pâle, axes en français.
 * SVG fait main — aucune dépendance de charting (SPEC.md, décision 3).
 */
import { computed } from 'vue';
import type { NetWorthPoint } from '../api/types.js';
import { formatMins } from '../utils/money.js';
import { axisMonthLabel } from '../utils/dates.js';

const props = defineProps<{ points: NetWorthPoint[] }>();

const W = 1000;
const H = 460;
const PAD_L = 110;
const PAD_R = 10;
const PAD_T = 14;
const PAD_B = 34;

const plotW = W - PAD_L - PAD_R;
const plotH = H - PAD_T - PAD_B;

/** Pas de l'axe Y : valeur « nice » (1/2/5/10×10^n) proche de max/6, en centimes. */
const axisStep = computed(() => {
  const raw = maxValue();
  if (raw <= 0) return 10000; // période vide / nulle : axe 0..500 €
  const rough = raw / 6;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
});

function maxValue(): number {
  let raw = 0;
  for (const p of props.points) raw = Math.max(raw, p.assets_mins, p.debts_mins, p.net_worth_mins);
  return raw;
}

/** Maximale de l'axe Y : premier multiple « nice » du pas ≥ valeur max —
 *  pas d'espace blanc inutile au-dessus des données (ex. max 579 570 € → axe 600 000 €). */
const top = computed(() => {
  const raw = maxValue();
  if (raw <= 0) return 50000;
  return axisStep.value * Math.ceil(raw / axisStep.value);
});

const y = (v: number): number => PAD_T + plotH * (1 - Math.max(0, v) / top.value);
const barH = (v: number): number => (plotH * Math.max(0, v)) / top.value;

const n = computed(() => props.points.length);
const gw = computed(() => (n.value > 0 ? plotW / n.value : plotW));
const cx = (i: number): number => PAD_L + gw.value * (i + 0.5);
const bw = computed(() => Math.max(2, Math.min(30, gw.value * 0.32)));

const ticks = computed(() => {
  const k = Math.round(top.value / axisStep.value);
  return Array.from({ length: k + 1 }, (_, i) => axisStep.value * i);
});

const linePoints = computed(() =>
  props.points.map((p, i) => `${cx(i)},${y(p.net_worth_mins)}`).join(' '),
);
const areaPath = computed(() => {
  if (n.value === 0) return '';
  const zero = y(0);
  return `M ${cx(0)} ${zero} L ${linePoints.value.split(' ').join(' L ')} L ${cx(n.value - 1)} ${zero} Z`;
});

/** Libellé X : tous les mois si ≤ 14, sinon un mois sur deux (comme la reference). */
function showLabel(i: number): boolean {
  return n.value <= 14 || i % 2 === 0;
}
</script>

<template>
  <svg
    class="nw-chart"
    :viewBox="`0 0 ${W} ${H}`"
    role="img"
    :aria-label="`Chart Valeur nette : ${points.length} mois`"
  >
    <g>
      <template v-for="(t, i) in ticks" :key="i">
        <line class="nw-grid" :x1="PAD_L" :x2="W - PAD_R" :y1="y(t)" :y2="y(t)" />
        <text class="nw-axis" :x="PAD_L - 8" :y="y(t) + 4" text-anchor="end">{{ formatMins(t) }}</text>
      </template>
    </g>
    <path v-if="n > 0" class="nw-area" :d="areaPath" />
    <polyline v-if="n > 0" class="nw-line" fill="none" :points="linePoints" />
    <g v-for="(p, i) in points" :key="p.month">
      <rect class="nw-debt" :x="cx(i) - bw - 1" :y="y(p.debts_mins)" :width="bw" :height="barH(p.debts_mins)" />
      <rect class="nw-asset" :x="cx(i) + 1" :y="y(p.assets_mins)" :width="bw" :height="barH(p.assets_mins)" />
      <text v-if="showLabel(i)" class="nw-axis" :x="cx(i)" :y="H - 10" text-anchor="middle">{{ axisMonthLabel(p.month) }}</text>
    </g>
  </svg>
</template>

<style scoped>
.nw-chart { display: block; width: 100%; height: auto; }
.nw-debt { fill: var(--ynab-debt); }
.nw-asset { fill: var(--ynab-asset); }
.nw-line { stroke: var(--ynab-line); stroke-width: 2.5; }
.nw-area { fill: var(--ynab-area); }
.nw-grid { stroke: var(--border); stroke-width: 1; }
.nw-axis { fill: var(--muted); font-size: 11px; }
</style>