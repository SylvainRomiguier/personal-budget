<script setup lang="ts">
/**
 * SPEC C1 — shell « sidebar + canvas » : toutes les vues occupent le canvas pleine
 * largeur ; les vues data (registre, budget) gèrent leur scroll interne, les vues
 * lecture/formulaire (tableau de bord, comptes, rapport) centrent une colonne lisible.
 */
import { computed, onMounted } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import AppSidebar from './components/AppSidebar.vue';
import { useThemeStore } from './stores/theme.js';

const route = useRoute();
const theme = useThemeStore();
onMounted(() => theme.apply());

// AC1.1/AC1.2 : vues data = canvas pleine largeur ; autres vues = colonne de lecture centrée.
// « report » rejoint le canvas : la vue Rapports (onglets + chart Valeur nette) occupe toute la largeur.
const mainClass = computed(() => (['register', 'budget', 'report'].includes(String(route.name)) ? 'canvas' : 'reading'));
</script>

<template>
  <div class="app">
    <AppSidebar />
    <main :class="mainClass">
      <RouterView />
    </main>
  </div>
</template>

<style>
/* ---- Tokens sémantiques (SPEC C4.5 : aucune couleur codée en dur dans les styles scopés) ---- */
:root {
  --bg: #f6f7fb;
  --card: #ffffff;
  --text: #1c2333;
  --muted: #6b7280;
  --accent: #2f6f4e;
  --danger: #b3261e;
  --border: #e3e6ee;
  /* CR-3 FR-14 : palette « Pastel Planner » — valeur saturée (bandeaux, texte blanc ≥ 4,5:1) + teinte pâle. */
  --green: #1e7e5a;
  --green-tint: #e9f6ef;
  --blue: #2563b8;
  --blue-tint: #eaf1fb;
  --orange: #bc5a10;
  --orange-tint: #fdf1e2;
  --purple: #6d3bbf;
  --purple-tint: #f2ecfb;
  --teal: #0e7c86;
  --teal-tint: #e5f5f6;
  /* Bandeaux de tableaux : restent saturés dans les deux thèmes (texte blanc dessus). */
  --green-band: #1e7e5a;
  --blue-band: #2563b8;
  --orange-band: #bc5a10;
  --purple-band: #6d3bbf;
  --teal-band: #0e7c86;
  /* Fonds d'état (SPEC C4.5 : ex-colores codés en dur dans les vues). */
  --danger-bg: #fdecea;
  --info-bg: #e8f3ec;
  --warn-bg: #fff4e0;
  --warn-text: #8a5b00;
  --draft-bg: #f2fbf4;
  --cell-hover: #eef4f0;
  /* Colonne du mois ciblé : teinte dérivée de l'accent (lisible dans les deux thèmes). */
  --col-focused-bg: color-mix(in srgb, var(--blue) 14%, var(--card));
  --zebra: rgb(255 255 255 / 55%);
  /* Chrome sombre (en-têtes du BudgetView, onglets de mois) — tokens dédiés pour le dark mode. */
  --chrome: #24313a;
  --chrome-2: #33454f;
  --chrome-3: #3c4a54;
  --chrome-4: #4a5a66;
  --chrome-text: #dce8ef;
  --chrome-muted: #cfe0ea;
  --sidebar-bg: #1a6f8e;
  --focus-ring: #2563b8;
  /* Rail de navigation : constante dans les deux thèmes (comme le bleu YNAB4). */
  --rail-text: #eaf6fb;
  --rail-muted: #cfe9f2;
  --rail-dim: #dceef5;
  --rail-empty: #a9d4e2;
  --rail-negative: #ffb3ab;
  --on-band: #ffffff;
  /* Rapport YNAB4 « Valeur nette » (SPEC.md §6) : chart + panneau sombre, constants dans les deux thèmes. */
  --ynab-debt: #e0502e;
  --ynab-asset: #a6d3e2;
  --ynab-line: #5c7c8c;
  --ynab-area: #f1f1da;
  --ynab-panel: #4d5b66;
  --ynab-panel-text: #f2f6f8;
  --ynab-panel-muted: #b9c6cf;
}

/* ---- SPEC C6 : thème sombre (overrides de tokens uniquement ; aucun changement de layout) ---- */
[data-theme='dark'] {
  --bg: #10141b;
  --card: #191f29;
  --text: #e7ebf3;
  --muted: #98a2b3;
  --border: #2a3140;
  --accent: #57c795;
  --danger: #ff7a70;
  --green: #57c795;
  --green-tint: #14352a;
  --blue: #7aa7ff;
  --blue-tint: #16283f;
  --orange: #e79a52;
  --orange-tint: #3a2410;
  --purple: #b795ff;
  --purple-tint: #2a1f45;
  --teal: #45c6d2;
  --teal-tint: #0e3336;
  --danger-bg: #3a201e;
  --info-bg: #143024;
  --warn-bg: #37290f;
  --warn-text: #e6c079;
  --draft-bg: #16301f;
  --cell-hover: #1d2a22;
  --zebra: rgb(255 255 255 / 4%);
  --chrome: #0b0e13;
  --chrome-2: #161c24;
  --chrome-3: #1d2530;
  --chrome-4: #27313d;
  --chrome-text: #cfd8e3;
  --chrome-muted: #9fb0c0;
}

* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
}

/* ---- SPEC C1 : shell sidebar + canvas ---- */
.app { height: 100vh; display: flex; flex-direction: row; align-items: stretch; overflow: hidden; }
main { flex: 1; min-width: 0; padding: 24px; overflow-y: auto; }
/* Vues lecture/formulaire : colonne de lecture centrée dans le canvas. */
main.reading > * { width: 100%; max-width: 1080px; margin-inline: auto; }
/* Vues data : la vue gère son scroll interne (registre, budget). */
main.canvas { padding: 0; display: flex; flex-direction: column; overflow: hidden; }

.brand { font-weight: 700; display: inline-flex; align-items: center; gap: 8px; }
.card {
  background: var(--card); border: 1px solid var(--border); border-radius: 12px;
  padding: 16px 20px; margin-bottom: 16px;
}
h1 { font-size: 1.4rem; margin: 0 0 12px; }
h2 { font-size: 1.1rem; margin: 0 0 10px; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-weight: 600; font-size: 0.85rem; text-transform: uppercase; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
button {
  background: var(--accent); color: #fff; border: 0; border-radius: 8px;
  padding: 8px 14px; cursor: pointer; font-size: 0.95rem;
}
button.secondary { background: #eef0f5; color: var(--text); }
[data-theme='dark'] button.secondary { background: var(--chrome-3); color: var(--chrome-text); }
button.danger { background: var(--danger); }
button:disabled { opacity: 0.5; cursor: not-allowed; }
button.icon-btn {
  background: transparent; border: none; padding: 4px; color: var(--muted);
  display: inline-flex; align-items: center; justify-content: center; border-radius: 6px;
}
button.icon-btn:hover { color: var(--accent); background: #eef0f5; }
[data-theme='dark'] button.icon-btn:hover { background: var(--chrome-2); }
/* SPEC C4.1 : anneau de focus visible partout. */
:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.modal-backdrop {
  position: fixed; inset: 0; background: rgb(0 0 0 / 0.35); z-index: 50;
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.modal {
  background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px;
  width: 100%; max-width: 560px; display: flex; flex-direction: column; gap: 12px;
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.18);
}
.modal h2 { margin: 0; font-size: 1.05rem; }
.modal-actions { display: flex; gap: 8px; justify-content: flex-end; }
input, select, textarea {
  border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px;
  font-size: 0.95rem; background: var(--card); color: var(--text);
}
input.num { text-align: right; font-variant-numeric: tabular-nums; }
label { display: block; font-size: 0.85rem; color: var(--muted); margin: 8px 0 4px; }
.form-row { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
.form-row > div { display: flex; flex-direction: column; }
.alert { padding: 10px 14px; border-radius: 8px; margin: 8px 0; }
.alert.error { background: var(--danger-bg); color: var(--danger); }
.alert.info { background: var(--info-bg); color: var(--accent); }
.alert.warn { background: var(--warn-bg); color: var(--warn-text); }
.muted { color: var(--muted); }
.negative { color: var(--danger); font-weight: 600; }
.positive { color: var(--accent); }
.month-nav { display: flex; align-items: center; gap: 10px; }
.badge { font-size: 0.75rem; background: #eef0f5; border-radius: 999px; padding: 2px 8px; color: var(--muted); }
[data-theme='dark'] .badge { background: var(--chrome-3); color: var(--chrome-text); }

/* ---- CR-3 FR-14 : système de design « Pastel Planner » ---- */
.card--green { background: var(--green-tint); border-color: color-mix(in srgb, var(--green-band) 35%, #fff); }
.card--blue { background: var(--blue-tint); border-color: color-mix(in srgb, var(--blue-band) 35%, #fff); }
.card--orange { background: var(--orange-tint); border-color: color-mix(in srgb, var(--orange-band) 35%, #fff); }
.card--purple { background: var(--purple-tint); border-color: color-mix(in srgb, var(--purple-band) 35%, #fff); }
.card--teal { background: var(--teal-tint); border-color: color-mix(in srgb, var(--teal-band) 35%, #fff); }
[data-theme='dark'] .card--green { border-color: color-mix(in srgb, var(--green-band) 60%, #000); }
[data-theme='dark'] .card--blue { border-color: color-mix(in srgb, var(--blue-band) 60%, #000); }
[data-theme='dark'] .card--orange { border-color: color-mix(in srgb, var(--orange-band) 60%, #000); }
[data-theme='dark'] .card--purple { border-color: color-mix(in srgb, var(--purple-band) 60%, #000); }
[data-theme='dark'] .card--teal { border-color: color-mix(in srgb, var(--teal-band) 60%, #000); }

/* En-tête de section : pastille icône + titre majuscule + sous-titre atténué. */
.section-head { display: flex; align-items: center; gap: 10px; margin: 0 0 12px; }
.section-head h2 { margin: 0; text-transform: uppercase; font-size: 1rem; letter-spacing: 0.03em; }
.section-head .sub { margin: 0; color: var(--muted); font-size: 0.85rem; }
.icon-badge {
  width: 30px; height: 30px; border-radius: 8px; flex: none;
  display: inline-flex; align-items: center; justify-content: center; color: var(--on-band);
}
.icon-badge.ib-green { background: var(--green-band); }
.icon-badge.ib-blue { background: var(--blue-band); }
.icon-badge.ib-orange { background: var(--orange-band); }
.icon-badge.ib-purple { background: var(--purple-band); }
.icon-badge.ib-teal { background: var(--teal-band); }

/* Tableaux à bandeaux colorés : en-tête saturé (texte blanc), zèbre pâle, ligne TOTAL teintée. */
table.banded thead th { color: var(--on-band); }
table.banded-blue thead th { background: var(--blue-band); }
table.banded-orange thead th { background: var(--orange-band); }
table.banded-purple thead th { background: var(--purple-band); }
table.banded-teal thead th { background: var(--teal-band); }
table.banded-green thead th { background: var(--green-band); }
table.banded tbody tr:nth-child(even) td { background: var(--zebra); }
table.banded tbody tr.total-row td,
table.banded tbody tr.total-row th { background: var(--card); border-top: 2px solid var(--border); }

/* Cartes KPI du Tableau de bord. */
.kpi-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 16px; }
.kpi { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 12px; border: 1px solid; background: var(--card); }
.kpi--green { border-color: var(--green-band); }
.kpi--blue { border-color: var(--blue-band); }
.kpi--orange { border-color: var(--orange-band); }
.kpi--purple { border-color: var(--purple-band); }
.kpi .icon-badge { width: 38px; height: 38px; border-radius: 10px; }
.kpi .label { margin: 0; font-size: 0.72rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
.kpi .value { margin: 2px 0 0; font-size: 1.3rem; font-weight: 700; font-variant-numeric: tabular-nums; }

/* CR-4 FR-15 : actions en icônes alignées à droite. */
button.icon-btn.danger:hover { color: var(--danger); background: var(--danger-bg); }
/* Largeur fixe : le registre est en table-layout fixed, 1% y écraserait la colonne. */
th.actions-col, td.actions-col { text-align: right; width: 170px; }
.head-actions { margin-left: auto; display: inline-flex; gap: 4px; }
.group-block { margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--border); }
.section-head h2.keep-case { text-transform: none; }

/* Barre de progression linéaire. */
.bar { display: inline-block; vertical-align: middle; width: 90px; height: 8px; border-radius: 999px; background: #e6e8f0; overflow: hidden; }
[data-theme='dark'] .bar { background: var(--chrome-3); }
.bar > span { display: block; height: 100%; border-radius: 999px; background: var(--green-band); }
.bar.over > span { background: var(--danger); }
</style>