<script setup lang="ts">
import { RouterLink, RouterView, useRoute } from 'vue-router';
import IconAction from './components/IconAction.vue';

const route = useRoute();
</script>

<template>
  <div class="app" :class="{ 'app-full': route.name === 'budget' }">
    <header class="topbar">
      <span class="brand"><span class="icon-badge ib-green"><IconAction name="wallet" :size="18" /></span> Personal Budget</span>
      <nav>
        <RouterLink to="/">Tableau de bord</RouterLink>
        <RouterLink to="/saisie">Saisie</RouterLink>
        <RouterLink to="/budget">Budget mensuel</RouterLink>
        <RouterLink to="/comptes">Comptes &amp; enveloppes</RouterLink>
        <RouterLink to="/transactions">Transactions</RouterLink>
        <RouterLink to="/rapport">Rapport</RouterLink>
      </nav>
    </header>
    <main>
      <RouterView />
    </main>
  </div>
</template>

<style>
:root {
  --bg: #f6f7fb;
  --card: #ffffff;
  --text: #1c2333;
  --muted: #6b7280;
  --accent: #2f6f4e;
  --danger: #b3261e;
  --border: #e3e6ee;
  /* CR-3 FR-14 : palette « Pastel Planner » (référence : affiche Personal Budget Planner).
     Chaque famille a une valeur saturée (bandeaux d'en-têtes, texte blanc ≥ 4,5:1) et une teinte pâle (fonds). */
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
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
}
.app { min-height: 100vh; display: flex; flex-direction: column; }
.topbar {
  display: flex; align-items: center; gap: 24px; flex-wrap: wrap;
  padding: 12px 24px; background: var(--card); border-bottom: 1px solid var(--border);
  position: sticky; top: 0;
}
.brand { font-weight: 700; }
.topbar nav { display: flex; gap: 4px; flex-wrap: wrap; }
.topbar nav a {
  padding: 6px 12px; border-radius: 8px; text-decoration: none; color: var(--muted);
}
.topbar nav a.router-link-active { background: var(--accent); color: #fff; }
main { flex: 1; padding: 24px; max-width: 1100px; width: 100%; margin: 0 auto; }
/* CR-1 : la vue Budget mensuel occupe tout largeur × tout hauteur (la grille défile en interne). */
.app.app-full { height: 100vh; }
.app.app-full main { max-width: none; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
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
button.danger { background: var(--danger); }
button:disabled { opacity: 0.5; cursor: not-allowed; }
button.icon-btn {
  background: transparent; border: none; padding: 4px; color: var(--muted);
  display: inline-flex; align-items: center; justify-content: center; border-radius: 6px;
}
button.icon-btn:hover { color: var(--accent); background: #eef0f5; }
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
  font-size: 0.95rem; background: #fff; color: var(--text);
}
input.num { text-align: right; font-variant-numeric: tabular-nums; }
label { display: block; font-size: 0.85rem; color: var(--muted); margin: 8px 0 4px; }
.form-row { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
.form-row > div { display: flex; flex-direction: column; }
.alert { padding: 10px 14px; border-radius: 8px; margin: 8px 0; }
.alert.error { background: #fdecea; color: var(--danger); }
.alert.info { background: #e8f3ec; color: var(--accent); }
.alert.warn { background: #fff4e0; color: #8a5b00; }
.muted { color: var(--muted); }
.negative { color: var(--danger); font-weight: 600; }
.positive { color: var(--accent); }
.month-nav { display: flex; align-items: center; gap: 10px; }
.badge { font-size: 0.75rem; background: #eef0f5; border-radius: 999px; padding: 2px 8px; color: var(--muted); }

/* ---- CR-3 FR-14 : système de design « Pastel Planner » (design-only, aucun changement de comportement) ---- */
.brand { display: inline-flex; align-items: center; gap: 8px; }
.topbar nav a:hover { background: var(--green-tint); color: var(--text); }

/* Coquilles de carte colorées : fond teinté + bordure 1px de la teinte saturée mélangée au blanc. */
.card--green { background: var(--green-tint); border-color: color-mix(in srgb, var(--green) 35%, #fff); }
.card--blue { background: var(--blue-tint); border-color: color-mix(in srgb, var(--blue) 35%, #fff); }
.card--orange { background: var(--orange-tint); border-color: color-mix(in srgb, var(--orange) 35%, #fff); }
.card--purple { background: var(--purple-tint); border-color: color-mix(in srgb, var(--purple) 35%, #fff); }
.card--teal { background: var(--teal-tint); border-color: color-mix(in srgb, var(--teal) 35%, #fff); }

/* En-tête de section : pastille icône + titre majuscule + sous-titre atténué (comme les blocs numérotés de l'affiche). */
.section-head { display: flex; align-items: center; gap: 10px; margin: 0 0 12px; }
.section-head h2 { margin: 0; text-transform: uppercase; font-size: 1rem; letter-spacing: 0.03em; }
.section-head .sub { margin: 0; color: var(--muted); font-size: 0.85rem; }
.icon-badge {
  width: 30px; height: 30px; border-radius: 8px; flex: none;
  display: inline-flex; align-items: center; justify-content: center; color: #fff;
}
.icon-badge.ib-green { background: var(--green); }
.icon-badge.ib-blue { background: var(--blue); }
.icon-badge.ib-orange { background: var(--orange); }
.icon-badge.ib-purple { background: var(--purple); }
.icon-badge.ib-teal { background: var(--teal); }

/* Tableaux à bandeaux colorés : en-tête saturé (texte blanc), zèbre pâle, ligne TOTAL teintée. */
table.banded thead th { color: #fff; }
table.banded-blue thead th { background: var(--blue); }
table.banded-orange thead th { background: var(--orange); }
table.banded-purple thead th { background: var(--purple); }
table.banded-teal thead th { background: var(--teal); }
table.banded-green thead th { background: var(--green); }
table.banded tbody tr:nth-child(even) td { background: rgb(255 255 255 / 55%); }
table.banded tbody tr.total-row td,
table.banded tbody tr.total-row th { background: rgb(255 255 255 / 85%); border-top: 2px solid var(--border); }

/* Cartes KPI du Tableau de bord (comme OVERVIEW DASHBOARD de l'affiche). */
.kpi-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 16px; }
.kpi { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 12px; border: 1px solid; background: var(--card); }
.kpi--green { border-color: var(--green); }
.kpi--blue { border-color: var(--blue); }
.kpi--orange { border-color: var(--orange); }
.kpi--purple { border-color: var(--purple); }
.kpi .icon-badge { width: 38px; height: 38px; border-radius: 10px; }
.kpi .label { margin: 0; font-size: 0.72rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
.kpi .value { margin: 2px 0 0; font-size: 1.3rem; font-weight: 700; font-variant-numeric: tabular-nums; }

/* CR-4 FR-15 : actions en icônes alignées à droite, blocs de groupe lisibles. */
button.icon-btn.danger:hover { color: var(--danger); background: #fdecea; }
th.actions-col, td.actions-col { text-align: right; width: 1%; white-space: nowrap; }
.head-actions { margin-left: auto; display: inline-flex; gap: 4px; }
.group-block { margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--border); }
.section-head h2.keep-case { text-transform: none; }

/* Barre de progression linéaire (comme % USED / PROGRESS de l'affiche). */
.bar { display: inline-block; vertical-align: middle; width: 90px; height: 8px; border-radius: 999px; background: #e6e8f0; overflow: hidden; }
.bar > span { display: block; height: 100%; border-radius: 999px; background: var(--green); }
.bar.over > span { background: var(--danger); }
</style>