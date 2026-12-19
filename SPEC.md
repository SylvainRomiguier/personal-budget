# SPEC — Account screen as full YNAB4 register + removal of Transactions & Saisie menus

> Version : 1.0
> Date : 2026-12-19
> Auteur : Sylvain + assistant Pi
> Statut : **approuvée par l'utilisateur — implémentée (C1→C4, tests verts)**
> Reference design : `../personal-budget-templates/Account-transactions.png` (YNAB 4 register)
> Complète : `specifications.md` v2.0 (vision, architecture hexagonale, conventions money, état actuel de l'app)

## 1. Objective

Turn the read-only account register (`/compte/:id`, `RegisterView.vue`) into a full YNAB4-style
register where the user can **create, update and delete transactions and transfers directly in the
table** (inline editing), with a toolbar (search + date filter) and bottom action buttons.

Remove the **Transactions** (`/transactions`) and **Saisie** (`/saisie`) menu options entirely:
their entry/filter functionality is absorbed by the register screen.

- **Target user** : Sylvain, single user, French UI, local-only app.
- **Backend** : no changes. `POST/PATCH/DELETE /api/transactions` and `GET /api/transactions`
  (filters `account_id`, `q`, `from`, `to`, `type`) already exist; transfers are a **single row**
  with `type: 'transfer'` + `transfer_account_id`. All new filtering is client-side.
- **Money convention** (unchanged, FR-02/A3) : amounts stored as integer minutes; expense negative,
  income positive, transfer positive magnitude; the backend applies the sign convention. UI sends
  positive magnitudes via `parseAmountInput`.

## 2. Capability map

| ID | Capability | Depends on | Build order |
|----|------------|------------|-------------|
| C1 | Removal of Transactions & Saisie (routes, views, sidebar links, their tests) | — | 1 |
| C2 | Register toolbar : search + date-range presets (client-side) | C1 | 2 |
| C3 | Inline CRUD : create row, edit cells in place, delete with confirm | C1 | 3 |
| C4 | Transfers created/edited/deleted from the register | C3 | 3 |

C1 first so removed views/tests don't linger; C2 and C3/C4 are independent within `RegisterView.vue`.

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
| `frontend/src/views/RegisterView.vue` | **Rework** : toolbar, inline editing, new-row form, delete confirm |
| `frontend/src/components/AppSidebar.vue` | **Edit** : remove `Saisie` and `Transactions` nav links |
| `frontend/src/router.ts` | **Edit** : remove `/saisie` + `/transactions` routes; add catch-all redirect to `/` |
| `frontend/src/views/TransactionsView.vue` | **Delete** |
| `frontend/src/views/TransactionEntryView.vue` | **Delete** |
| `frontend/test/transactions-view.spec.ts` | **Delete** (coverage moves to register spec) |
| `frontend/test/transaction-entry.spec.ts` | **Delete** |
| `frontend/test/register-view.spec.ts` | **Add** (new, see §7) |
| backend | **Untouched** |

No new component files unless `RegisterView.vue` becomes unwieldy (> ~400 lines); inline-edit
state lives in the view. No new npm dependencies.

## 5. UI & behavior (acceptance criteria)

### C1 — removals
- AC1.1 Sidebar no longer shows « Saisie » or « Transactions »; all other nav entries unchanged.
- AC1.2 Routes `/saisie` and `/transactions` are gone; visiting them redirects to `/` (catch-all).
- AC1.3 `vue-tsc` passes with no dangling imports; `npm test` green without the two deleted specs.

### C2 — toolbar (YNAB4 screenshot top bar)
- AC2.1 Search box filters rows client-side on payee + note (case-insensitive substring), placeholder
  « Rechercher… ». Empty query shows all rows of the account.
- AC2.2 Date dropdown presets : « Toutes les dates » (default), « Ce mois-ci », « Le mois dernier »,
  « Cette année ». Filtering is client-side on the account's rows.
- AC2.3 Filters compose (search AND date preset). Filters do **not** affect the footer balances
  (footer always reflects the whole account, as in YNAB4) and do not trigger network calls.
- AC2.4 Filters reset when navigating to another account.

### C3 — inline CRUD
- AC3.1 New transaction : bottom button « + Ajouter une transaction » appends an editable row at the
  top of the list with inline controls : type select (Dépense/Revenu/Transfert), date, amount
  (positive magnitude), type-dependent field (enveloppe select for expense ; destination-account
  select for transfer ; none for income), payee, note, and Enregistrer/Annuler actions.
- AC3.2 Validation mirrors `TransactionEntryView` rules, client-side before the API call : amount
  > 0 via `parseAmountInput`; expense requires an enveloppe ; transfer requires a different account.
  Errors shown in the existing `store.error` alert style.
- AC3.3 Editing existing rows is **inline, per cell** : clicking a cell (date / payee / note /
  amount / enveloppe-or-destination) swaps it for an input; Enter or blur commits (`PATCH` via
  `store.updateTransaction`), Escape cancels. Amount cell accepts a positive magnitude; the backend
  applies the sign convention.
- AC3.4 Type change of an existing row is possible : the enveloppe cell editor for a row being
  edited shows a compact type selector (Dépense/Revenu/Transfert) plus the contextual select.
- AC3.5 Delete : trash icon per row opens a confirm modal (« Supprimer cette transaction ? ») ; on
  confirm calls `store.removeTransaction`. Cancel leaves the row untouched.
- AC3.6 Cleared checkbox column, reconcile footer and reconcile modal keep current behavior.
- AC3.7 After any mutation, sidebar balances and Budget view refresh (existing store actions
  reload transactions + month data).

### C4 — transfers
- AC4.1 Creating a transfer (type Transfert at creation, or type switched inline) requires a
  destination account ≠ source account ; the row displays the destination account name in the
  enveloppe column (e.g. « → Épargne »).
- AC4.2 Transfers created here appear in **both** accounts' registers (existing `contribution()`
  logic) and in sidebar balances, with no backend change.
- AC4.3 Editing a transfer's destination account or deleting it works like C3.

## 6. Code style

- Vue 3 `<script setup lang="ts">`, French UI strings, French comments referencing acceptance
  criteria (AC-xx) as existing files do (`// AC-3.5`).
- Mutations go through the Pinia store actions (`addTransaction`, `updateTransaction`,
  `removeTransaction`) — never `fetch` inside components.
- Amounts always integer minutes; use `formatMins` / `parseAmountInput` for display/parse; never
  float arithmetic.
- Scoped CSS reusing existing palette variables (`--card`, `--border`, `--muted`) and the
  YNAB4-blue sidebar look already in place.
- Accessibility : every icon button keeps `aria-label`/`title` (existing `IconAction` pattern);
  inline editors are real `<input>`/`<select>` elements focusable by keyboard.

## 7. Testing strategy

- **Frontend component tests** (`frontend/test/register-view.spec.ts`, vitest + happy-dom +
  @vue/test-utils, mirroring the mocked-`api` pattern of existing specs) :
  - rows render with Débit/Crédit split and formatted amounts;
  - toolbar : search filters on payee/note ; date preset filters ; combined filters;
  - inline edit : cell click → input, commit on blur/Enter calls `patchTransaction` with correct
    patch ; Escape cancels ;
  - new-row : create expense (enveloppe required), create transfer (destination required, ≠ source),
    validation errors surfaced;
  - delete : confirm modal → `deleteTransaction` called ; cancel → nothing;
  - cleared toggle and footer balances unchanged behavior.
  `useRoute` mocked via `vi.mock('vue-router')` to supply `params.id`.
- **Deleted specs** : `transactions-view.spec.ts`, `transaction-entry.spec.ts` removed with their
  views; equivalent coverage lives in the register spec.
- **Backend** : untouched; existing 100+ tests must stay green.
- **Gate** : `npm test` and `npm run typecheck` green before commit.

## 8. Boundaries

**Always**
- French UI ; integer-minutes money ; store-mediated mutations ; existing palette/UX patterns.
- Keep the hexagonal backend untouched (no routes, schemas or migrations changed).
- Keep `specifications.md` v1.0 as the reference for global conventions.

**Ask first**
- Any backend change (even "small"), new npm dependency, route changes beyond §4, changes to other
  views' layouts, or persistence/schema implications.
- Changing the sign convention or the transfer data model.

**Never**
- Floats for money; auth, cloud sync or network calls beyond localhost; deleting the
  `POST/PATCH/DELETE /api/transactions` endpoints (the register depends on them); removing the
  cleared/reconcile footer.

## 9. Out of scope

- Scheduled transactions, Reports screen (todo U6), CSV/YNAB4 import UI changes, splits,
  multi-currency, mobile layout polish beyond current.