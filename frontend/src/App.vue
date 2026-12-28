<!-- created by Sylvain -->
<script setup lang="ts">
/**
 * SPEC C1 — shell « sidebar + canvas » : toutes les vues occupent le canvas pleine
 * largeur ; les vues data (registre, budget) gèrent leur scroll interne, les vues
 * lecture/formulaire (tableau de bord, comptes, rapport) centrent une colonne lisible.
 */
import { computed } from 'vue';
import { RouterView, useRoute } from 'vue-router';
import AppSidebar from './components/AppSidebar.vue';

const route = useRoute();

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
/* ---- Tokens sémantiques (SPEC C4.5 : aucune couleur codée en dur dans les styles scopés) ----
   SPEC-glass-tokens : palette du kit « Mindora » (sauge / bleu pâle / ardoise / blanc cassé / rose),
   thème clair uniquement — le bloc sombre (SPEC C6) est supprimé. ---- */
:root {
  /* Typographies du kit : Inter (titres), DM Sans (texte). */
  --font-heading: 'Inter', system-ui, -apple-system, sans-serif;
  --font-body: 'DM Sans', system-ui, -apple-system, sans-serif;
  /* Couleurs brutes du kit. */
  --sage: #5e8b7e;
  --sage-deep: #4a7265;
  --sky: #a7c7e7;
  --slate: #2f3e46;
  --slate-soft: #5c6e78;
  --paper: #f1f5f4;
  --rose: #e8aeb7;
  /* Tokens sémantiques (noms conservés, valeurs remappées). */
  --bg: var(--paper);
  --card: #ffffff;
  --text: var(--slate);
  --muted: var(--slate-soft);
  --accent: var(--sage);
  --danger: #b3261e;
  --border: rgb(47 62 70 / 12%);
  /* Palette « Pastel Planner » (CR-3 FR-14) : valeur saturée (bandeaux, texte blanc ≥ 4,5:1) + teinte pâle. */
  --green: var(--sage);
  --green-tint: color-mix(in srgb, var(--sage) 12%, var(--paper));
  --blue: #2563b8;
  --blue-tint: color-mix(in srgb, var(--sky) 30%, var(--paper));
  --orange: #bc5a10;
  --orange-tint: #fdf1e2;
  --purple: #6d3bbf;
  --purple-tint: #f2ecfb;
  --teal: #0e7c86;
  --teal-tint: color-mix(in srgb, var(--sky) 22%, var(--paper));
  /* Bandeaux de tableaux : saturés (texte blanc dessus). Vert → sauge foncée (5,40:1). */
  --green-band: var(--sage-deep);
  --blue-band: #3e6fa8;
  --orange-band: #bc5a10;
  --purple-band: #6d3bbf;
  --teal-band: #0e7c86;
  /* Fonds d'état. */
  --danger-bg: #fdecea;
  --info-bg: #e9f3ee;
  --warn-bg: #fff4e0;
  --warn-text: #8a5b00;
  --draft-bg: #eaf4ef;
  --cell-hover: #eaf1ed;
  /* Colonne du mois ciblé : teinte dérivée de l'accent. */
  --col-focused-bg: color-mix(in srgb, var(--blue) 14%, var(--card));
  --zebra: rgb(255 255 255 / 55%);
  /* Chrome (en-têtes du BudgetView, onglets de mois) : ardoise claire du kit. */
  --chrome: var(--slate);
  --chrome-2: #3d515c;
  --chrome-3: #4a616e;
  --chrome-4: #5c7482;
  --chrome-text: var(--paper);
  --chrome-muted: #c9d6dc;
  --sidebar-bg: var(--slate);
  --focus-ring: var(--sage-deep);
  /* Rail de navigation : ardoise (comme le bleu YNAB4). */
  --rail-text: var(--paper);
  --rail-muted: #c9d6dc;
  --rail-dim: #dce7eb;
  --rail-empty: #9fb4bc;
  --rail-negative: #ffb3ab;
  --on-band: #ffffff;
  /* Rapport YNAB4 « Valeur nette » (SPEC.md §6) : couleurs de séries inchangées. */
  --ynab-debt: #e0502e;
  --ynab-asset: #a6d3e2;
  --ynab-line: #5c7c8c;
  --ynab-area: #f1f1da;
  --ynab-panel: #4d5b66;
  --ynab-panel-text: #f2f6f8;
  --ynab-panel-muted: #b9c6cf;
  /* Surfaces glass (SPEC-glass-tokens §4.4) : consommées par glass-components / glass-views. */
  --glass-bg: rgb(255 255 255 / 55%);
  --glass-bg-strong: rgb(255 255 255 / 78%);
  --glass-bg-deep: rgb(47 62 70 / 72%);
  --glass-border: rgb(255 255 255 / 65%);
  --glass-border-deep: rgb(255 255 255 / 18%);
  --glass-blur: 14px;
  --glass-radius: 16px;
  --glass-radius-lg: 20px;
  --glass-shadow: 0 8px 32px rgb(47 62 70 / 12%);
  --glass-shadow-sm: 0 2px 10px rgb(47 62 70 / 8%);
}

* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: var(--font-body);
  background: var(--bg);
  color: var(--text);
}
h1, h2 { font-family: var(--font-heading); }

/* ---- SPEC C1 : shell sidebar + canvas ---- */
/* Scène glass : photo de verre dépoli (Pexels #19889196, Tim Moss Holder,
   licence libre) sous un lavis dégradé clair — la texture de la photo donne
   au backdrop-filter quelque chose à réfranger ; le lavis garde le contraste.
   Fallback sans image : --paper sur body. */
.app {
  height: 100vh; display: flex; flex-direction: row; align-items: stretch; overflow: hidden;
  background:
    radial-gradient(1200px 600px at 15% -10%, rgb(167 199 231 / 45%), transparent 60%),
    radial-gradient(1000px 700px at 90% 110%, rgb(94 139 126 / 35%), transparent 60%),
    linear-gradient(160deg, rgb(220 233 230 / 45%) 0%, rgb(191 211 221 / 35%) 45%, rgb(126 154 166 / 30%) 100%),
    url('/background.jpg');
  background-size: cover;
  background-position: center;
  background-attachment: fixed;
}

/* Fallback sans backdrop-filter : les surfaces glass deviennent opaques. */
@supports not (backdrop-filter: blur(1px)) {
  :root { --glass-bg: #ffffff; --glass-bg-strong: #ffffff; --glass-bg-deep: var(--slate); }
}

/* Transitions glass neutralisées pour les utilisateurs sensibles au mouvement. */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}
main { flex: 1; min-width: 0; padding: 24px; overflow-y: auto; }
/* Vues lecture/formulaire : colonne de lecture centrée dans le canvas. */
main.reading > * { width: 100%; max-width: 1080px; margin-inline: auto; }
/* Vues data : la vue gère son scroll interne (registre, budget). */
main.canvas { padding: 0; display: flex; flex-direction: column; overflow: hidden; }

.brand { font-weight: 700; display: inline-flex; align-items: center; gap: 8px; }
.card {
  background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur));
  border: 1px solid var(--glass-border); border-radius: var(--glass-radius);
  box-shadow: var(--glass-shadow-sm);
  padding: 16px 20px; margin-bottom: 16px;
}
h1 { font-size: 1.4rem; margin: 0 0 12px; }
h2 { font-size: 1.1rem; margin: 0 0 10px; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-weight: 600; font-size: 0.85rem; text-transform: uppercase; }
td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
/* SPEC-glass-components §4 : primaire sauge foncée (5,40:1), secondaire rose décoratif. */
button {
  background: var(--sage-deep); color: #fff; border: 0; border-radius: 12px;
  padding: 8px 14px; cursor: pointer; font-size: 0.95rem;
}
button:hover { background: #3e6154; }
button:active { background: var(--slate); }
button.secondary {
  background: var(--rose); color: var(--slate); border-radius: 12px;
}
button.secondary:hover { background: color-mix(in srgb, var(--rose) 82%, var(--slate)); }
button.secondary:active { background: color-mix(in srgb, var(--rose) 70%, var(--slate)); }
/* Dormante : aucun appelant pour l'instant (à utiliser par glass-views si besoin). */
button.ghost { background: transparent; color: var(--sage-deep); }
button.ghost:hover { background: transparent; text-decoration: underline; }
button.danger { background: var(--danger); }
button.danger:hover { background: #9c231c; }
button:disabled { opacity: .45; cursor: not-allowed; }
button.icon-btn {
  background: transparent; border: none; padding: 4px; color: var(--muted);
  display: inline-flex; align-items: center; justify-content: center; border-radius: 6px;
}
button.icon-btn:hover { color: var(--accent); background: var(--cell-hover); border-radius: 12px; }
/* SPEC C4.1 : anneau de focus visible partout. */
:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }

.modal-backdrop {
  position: fixed; inset: 0; background: rgb(47 62 70 / 45%); z-index: 50;
  display: flex; align-items: center; justify-content: center; padding: 16px;
}
.modal {
  background: var(--glass-bg-strong); backdrop-filter: blur(var(--glass-blur));
  border: 1px solid var(--glass-border); border-radius: var(--glass-radius-lg); padding: 20px;
  width: 100%; max-width: 560px; display: flex; flex-direction: column; gap: 12px;
  box-shadow: var(--glass-shadow);
}
.modal h2 { margin: 0; font-size: 1.05rem; }
.modal-actions { display: flex; gap: 8px; justify-content: flex-end; }
input, select, textarea {
  border: 1px solid var(--glass-border); border-radius: 12px; padding: 8px 10px;
  font-size: 0.95rem; background: var(--glass-bg); color: var(--text);
  backdrop-filter: blur(var(--glass-blur));
}
input:focus-visible, select:focus-visible, textarea:focus-visible {
  box-shadow: 0 0 0 3px rgb(94 139 126 / 20%);
}
input[type='checkbox'] { accent-color: var(--sage); }
input.num { text-align: right; font-variant-numeric: tabular-nums; }
label { display: block; font-size: 0.85rem; color: var(--muted); margin: 8px 0 4px; }
.form-row { display: flex; gap: 12px; flex-wrap: wrap; align-items: flex-end; }
.form-row > div { display: flex; flex-direction: column; }
.alert { padding: 10px 14px; border-radius: 12px; margin: 8px 0; border: 1px solid var(--glass-border); }
.alert.error { background: var(--danger-bg); color: var(--danger); }
.alert.info { background: var(--info-bg); color: var(--accent); }
.alert.warn { background: var(--warn-bg); color: var(--warn-text); }
.muted { color: var(--muted); }
.negative { color: var(--danger); font-weight: 600; }
.positive { color: var(--accent); }
.month-nav { display: flex; align-items: center; gap: 10px; }
.badge { font-size: 0.75rem; background: var(--glass-bg-strong); border: 1px solid var(--glass-border); border-radius: 999px; padding: 2px 8px; color: var(--muted); }

/* ---- CR-3 FR-14 : système de design « Pastel Planner » ---- */
.card--green { background: var(--green-tint); border-color: color-mix(in srgb, var(--green-band) 35%, #fff); }
.card--blue { background: var(--blue-tint); border-color: color-mix(in srgb, var(--blue-band) 35%, #fff); }
.card--orange { background: var(--orange-tint); border-color: color-mix(in srgb, var(--orange-band) 35%, #fff); }
.card--purple { background: var(--purple-tint); border-color: color-mix(in srgb, var(--purple-band) 35%, #fff); }
.card--teal { background: var(--teal-tint); border-color: color-mix(in srgb, var(--teal-band) 35%, #fff); }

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
.kpi { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: var(--glass-radius); border: 1px solid var(--glass-border); background: var(--glass-bg); backdrop-filter: blur(var(--glass-blur)); box-shadow: var(--glass-shadow-sm); }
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
.bar { display: inline-block; vertical-align: middle; width: 90px; height: 8px; border-radius: 999px; background: var(--glass-bg); border: 1px solid var(--glass-border); overflow: hidden; }
.bar > span { display: block; height: 100%; border-radius: 999px; background: var(--sage); }
.bar.over > span { background: var(--danger); }
</style>