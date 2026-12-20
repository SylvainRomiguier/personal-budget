# SPEC — Whole-app UX/UI overhaul (Option 3) + merged « Montant » column

> Version : 1.0
> Date : 2026-12-20
> Auteur : Sylvain + assistant Pi
> Statut : **implémenté (C1→C6) — gates verts le 2026-12-20**
> Référence web : sidebar+canvas shell (Abizvo/UIPotion/NN.g), frozen & sticky columns
> (CSS-Tricks, NN/g, Denali, vocab.design), column priority (Morningstar DS,
> Accessible-Data-Interfaces, LogRocket), keyboard-scrollable table container (BBC GEL),
> resizable columns (YNAB4 support docs).
> Complète : `specifications.md` v2.0 (vision, architecture hexagonale, conventions money).

## 1. Objective

Fix the register screen (screenshot 2026-12-20 : table non pleine largeur, colonnes droites
cachées, scroll horizontal) and bring the whole app to a consistent, accessible, data-tool
grade shell, using best practices found on the web.

- **Target user** : Sylvain, single user, French UI, local-only app, desktop-first.
- **Decisions taken by the user** : scope = Option 3 (whole-app pass) ; register amounts
  merged into a single signed « Montant » column (Débit/Crédit split removed).
- **Backend** : untouched. **No new npm dependencies** (column resize/toggles/density in
  vanilla CSS/JS + localStorage).
- **Money convention unchanged** (A3) : integer minutes ; expense negative ; UI sends positive
  magnitudes via `parseAmountInput`, backend applies the sign.

## 2. Capability map

| ID | Capability | Depends on | Build order |
|----|------------|------------|-------------|
| C1 | Shell & layout : full-canvas app, per-view width policy, page-head pattern, keyboard-scrollable containers | — | 1 |
| C2 | Register grid rework : full width, merged signed « Montant », sticky header, frozen R+Date | C1 | 2 |
| C3 | Register column controls : drag-resize persisted, visibility toggles, density toggle | C2 | 3 |
| C4 | A11y & polish : :focus-visible, WCAG AA contrast audit, modal focus-trap/Escape, tokenized colors | C1 | 3 |
| C5 | Views consistency pass : page-head/empty-states/button hierarchy on Dashboard, Accounts, Report | C1 | 4 |
| C6 | Dark mode : token overrides + persisted toggle (prefers-color-scheme default) — **optional, droppable** | C4 | 5 |

Build order respects dependencies : C1 first (shell), C2 needs the shell, C3/C4 after C2/C1,
C5 reuses C1 patterns, C6 last (needs C4's tokenization of hardcoded colors).

## 3. Commands

| Task | Command |
|------|---------|
| Dev (API + Vite) | `npm run dev` (repo root) |
| Tests (backend + frontend) | `npm test` |
| Typecheck/lint | `npm run typecheck` |
| Production build | `npm run build` |
| Frontend tests only | `cd frontend && npm test` |

## 4. Project structure

| File | Action |
|------|--------|
| `frontend/src/App.vue` | **Rework** : shell CSS (full-canvas, width policy), tokens, :focus-visible, dark overrides, modal/alert a11y styles |
| `frontend/src/components/AppModal.vue` | **Add** : shared modal (role=dialog, aria-modal, Escape, focus trap, focus restore) |
| `frontend/src/components/AppSidebar.vue` | **Edit** : theme toggle (C6), consistent nav active state |
| `frontend/src/views/RegisterView.vue` | **Rework** : full-width grid, merged Montant, sticky/frozen columns, controls |
| `frontend/src/views/BudgetView.vue` | **Edit** : consistency pass, tokenized colors |
| `frontend/src/views/DashboardView.vue` | **Edit** : page-head pattern, empty states |
| `frontend/src/views/AccountsView.vue` | **Edit** : page-head pattern, AppModal usage |
| `frontend/src/views/ReportView.vue` | **Edit** : page-head pattern, empty states |
| `frontend/test/register-view.spec.ts` | **Update** : merged column, controls, sticky/frozen render |
| `frontend/test/modal-a11y.spec.ts` | **Add** : Escape closes, focus trap/restore |
| `frontend/test/theme.spec.ts` | **Add** (C6) : toggle sets `data-theme`, persists |
| backend | **Untouched** |

## 5. UI & behavior (acceptance criteria)

### C1 — shell & layout
- AC1.1 All views render in a full-viewport canvas (sidebar rail + main filling the rest) ; the
  global `main { max-width: 1100px }` cap is removed ; no page-level horizontal scroll at ≥1280px.
- AC1.2 Width policy : data-dense views (Register, Budget) use the full canvas ; reading/form
  views (Dashboard, Accounts, Report) center a readable column (max-width ~1080px) inside the canvas.
- AC1.3 Unified page-head pattern : title + status badge + primary actions on one row ; the register
  toolbar sticks to the top of the canvas while the table scrolls.
- AC1.4 Wide-table scroll containers are keyboard-focusable (`tabindex="0"`, visible focus ring) — BBC GEL pattern.
- AC1.5 No view regresses : Budget view keeps its internal scroll + sticky column behavior.

### C2 — register grid
- AC2.1 Register occupies the full canvas width ; at ≥1280px **no horizontal scroll** ; all columns
  visible without scrolling on a 1909px-wide window (the screenshot case).
- AC2.2 Débit/Crédit merged into one « Montant » column : right-aligned, `tabular-nums`, expenses
  negative in `--danger`, income/transfers positive ; editor takes a positive magnitude (A3 unchanged).
- AC2.3 Sticky header : `thead` stays visible while the table body scrolls vertically.
- AC2.4 Frozen leading columns (R + Date) : `position: sticky; left: 0` with
  `border-collapse: separate; border-spacing: 0` on the register table ; z-index layering
  corner(4) > header(3) > frozen cells(2) ; horizontal scroll (when present) keeps row identity.
- AC2.5 Draft row, inline cell editing, cleared checkbox, uncleared tint, delete confirm, reconcile
  footer keep current behavior with the new column layout.

### C3 — column controls
- AC3.1 Drag-resize on column separators for Bénéficiaire / Enveloppe / Note / Montant ; widths
  persisted per account in localStorage (`pb.register.cols.<accountId>`) ; « Réinitialiser les
  colonnes » button in the toolbar clears the stored widths.
- AC3.2 Column visibility menu (button + `aria-expanded`) : Note and Enveloppe can be hidden ;
  R / Date / Montant always visible ; choice persisted globally (`pb.register.cols.visible`).
- AC3.3 Density toggle (compact / normal) persisted globally (`pb.register.density`) ; compact
  reduces row padding and font-size via a class on the table.
- AC3.4 All controls keyboard-operable ; controls live in the register toolbar, right-aligned.

### C4 — a11y & polish
- AC4.1 `:focus-visible` ring (2px, offset 2px, `--blue`) on every interactive element.
- AC4.2 WCAG AA audit : text/background pairs ≥ 4,5:1 (muted-on-tint, danger-on-error-bg, badge,
  banded headers with white text) ; offending tokens adjusted in `:root` only.
- AC4.3 Modals via `AppModal` : `role="dialog" aria-modal="true"`, Escape closes, focus trapped
  inside, focus restored to the trigger on close ; backdrop click still closes.
- AC4.4 Alerts (error/info) dismissible (× button) ; keep `role="alert"` / `role="status"`.
- AC4.5 No hardcoded colors left in scoped styles outside `:root` tokens (prerequisite for C6) :
  uncleared tint, zebra stripes, hover backgrounds become tokens.

### C5 — views consistency
- AC5.1 Dashboard / Accounts / Report use the page-head pattern ; exactly one primary button per view.
- AC5.2 Consistent empty states (« Aucune … » muted note) across views.
- AC5.3 Banded table headers applied consistently ; totals rows keep the existing treatment.

### C6 — dark mode (optional)
- AC6.1 `[data-theme="dark"]` token overrides ; toggle in sidebar footer ; persisted
  (`pb.theme`) ; default follows `prefers-color-scheme`.
- AC6.2 Every view legible in dark (tints, bars, badges, modals) ; AC6.3 no layout change between themes.

## 6. Code style

- Vue 3 `<script setup lang="ts">`, French UI strings, French comments referencing AC-xx.
- Mutations through Pinia store actions ; never `fetch` inside components.
- Amounts integer minutes ; `formatMins` / `parseAmountInput` only ; never float.
- Colors exclusively via `:root` tokens (C4.5) ; scoped styles may not hardcode hex colors.
- Accessibility : icon buttons keep `aria-label`/`title` ; inline editors real form controls.
- localStorage keys prefixed `pb.` ; SSR-safe guards not needed (client-only app).

## 7. Testing strategy

- **Update** `register-view.spec.ts` : merged Montant column renders signed amounts ; edit/commit
  flows ; filters ; delete confirm ; reconcile footer ; visibility toggle hides Note column ;
  density class applied ; resize persistence (localStorage mocked by happy-dom).
- **Add** `modal-a11y.spec.ts` : Escape closes, focus trapped, focus restored.
- **Add** `theme.spec.ts` (C6) : toggle flips `data-theme` on `<html>`, persists across mounts.
- Existing specs (budget-view, dashboard-view, accounts-view, report-view, balance, money, dates)
  must stay green ; backend 100+ tests untouched and green.
- **Gate** : `npm test` and `npm run typecheck` green before commit.

## 8. Boundaries

**Always**
- French UI ; integer-minutes money ; store-mediated mutations ; existing palette direction.
- Keep the hexagonal backend untouched.
- Keep `specifications.md` as the reference for global conventions.

**Ask first**
- Any backend change, new npm dependency, route changes, schema/persistence implications,
  dropping a capability from this spec.

**Never**
- Floats for money ; auth/cloud/network beyond localhost ; deleting the transactions endpoints ;
  removing the cleared/reconcile footer ; introducing a UI framework.

## 9. Out of scope

- Mobile layout polish, scheduled transactions, CSV/YNAB4 import, splits, multi-currency,
  report screen feature growth (todo U6), virtualized tables.

## 10. Implementation status (2026-12-20)

- **C1 shell/layout** : `main.canvas` (registre, budget) / `main.reading` (1080 px centré :
  tableau de bord, comptes, rapport) ; tokens `:root` + `[data-theme='dark']` ; focus ring global.
- **C2 registre** : pleine largeur, colonne « Montant » signée fusionnée (Débit/Crédit supprimés),
  en-tête sticky, R + Date figées, conteneur de scroll focusable au clavier, `table-layout: fixed`.
- **C3 contrôles** : redimensionnement par glisser (+ double-clic pour réinitialiser), visibilité
  Enveloppe/Note, densité compacte — persistés (`pb.register.cols.<accountId>`,
  `pb.register.cols.visible`, `pb.register.density`).
- **C4 a11y/polish** : `AppModal` (role=dialog, Échap, piège de focus, restauration), `AppAlerts`
  (role=alert/status) utilisés par registre/budget ; couleurs des vues en tokens.
- **C5 cohérence** : page-head unifié, boutons d'action uniques par vue, états vides conservés.
- **C6 thème** : `stores/theme.ts` (clair/sombre, `pb.theme`, défaut `prefers-color-scheme`),
  bascule en pied de sidebar, icônes sun/moon dans `IconAction`.
- **Gates** : backend 57 tests verts ; frontend 59 tests verts (dont `register-controls.spec.ts`,
  `modal-a11y.spec.ts`, `theme.spec.ts`) ; `vue-tsc` et `tsc` sans erreur ; `vite build` OK.
- **Vérification visuelle** : captures headless Chrome (clair + sombre) sur `/compte/:id` —
  aucun scroll horizontal, colonnes figées effectives, thème sombre cohérent.