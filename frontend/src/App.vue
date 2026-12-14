<script setup lang="ts">
import { RouterLink, RouterView, useRoute } from 'vue-router';

const route = useRoute();
</script>

<template>
  <div class="app" :class="{ 'app-full': route.name === 'budget' }">
    <header class="topbar">
      <span class="brand">💶 Personal Budget</span>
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
</style>