# personal-budget

My Personal budget app to run locally — a YNAB-style envelope budgeting web app
(Vue 3 + Fastify + SQLite). **100% local**: no deployment, no external services,
no cloud sync, no network calls at runtime. All your data stays on your machine
(a local SQLite file).

## Requirements

- Node.js ≥ 22
- npm (npm workspaces)

## Install

```bash
npm install
```

## Run in development (full app)

```bash
npm run dev
```

This starts both servers concurrently:

- **API (Fastify)** on `http://127.0.0.1:3000` — `tsx watch`, restarts on change
- **UI (Vite)** on `http://localhost:5173` — open this in your browser; requests
  to `/api` are proxied to the backend automatically

To run only one side:

```bash
npm run dev -w backend     # API only (tsx watch)
npm run dev -w frontend     # UI only (Vite dev server, port 5173)
```

## Run in "production" mode (locally)

```bash
npm run build   # builds the frontend (Vite) and typechecks the backend
npm start       # Fastify serves the API and the built UI on port 3000
```

Then open `http://127.0.0.1:3000`. The server binds to `127.0.0.1` only — it is
never reachable from the network.

## Configuration

Environment variables (both optional):

| Variable  | Default                    | Description               |
|-----------|----------------------------|---------------------------|
| `PORT`    | `3000`                     | API port                  |
| `DB_PATH` | `backend/data/budget.db`   | SQLite database file path |
| `YNAB4_ON_BUDGET_ACCOUNTS`    | _(empty)_ | Comptes YNAB4 dans le budget (import) |
| `YNAB4_OFF_BUDGET_ACCOUNTS`   | _(empty)_ | Comptes hors budget (informatif) |
| `YNAB4_CLOSED_ACCOUNTS`        | _(empty)_ | Comptes clôturés YNAB4 (import) |

Les trois listes YNAB4 se règlent dans un fichier `.env` à la racine (gitignoré) ;
copiez `.env.example` vers `.env` et renseignez vos valeurs (noms exacts de la colonne
« Account », séparés par des virgules). Elles pilotent le classement des comptes à
l'import du registre (on-budget / hors-budget / clôturés) et restent hors du dépôt.

Example: `PORT=4000 DB_PATH=./my-budget.db npm start`

The database file is gitignored. There is **no seed data**: the first launch
starts with an empty database. To reset everything, stop the app and delete the
database file (or point `DB_PATH` at a fresh one).

## Tests & checks

```bash
npm test        # Vitest: backend (API via fastify.inject, SQLite) + frontend (Vue Test Utils)
npm run lint    # TypeScript typecheck (tsc for the backend, vue-tsc for the frontend)
```

## Usage guide

The app follows the YNAB envelope budgeting method ("zero-based budgeting").
The four rules:

1. Give every euro a job (an envelope) *before* you spend it
2. Roll with the changes (move money between envelopes)
3. Age your money
4. Live off last month's income

A YNAB4-style left sidebar navigates between the views (in French):

### 1. First launch

The database is empty — create your first account, then your envelopes.

### 2. Comptes & enveloppes (`/comptes`)

- Create an account with its opening balance; rename or close accounts at any
  time. Closing an account is a soft delete: its transactions are kept and it
  disappears from the default lists.
- Create envelope groups (e.g. "Fixed costs", "Variable costs") and envelopes
  inside them (e.g. "Rent", "Groceries"). Deleting a group soft-deletes its
  envelopes; existing transactions referencing them are kept.

### 3. Budget mensuel (`/budget`)

A YNAB-style sliding grid of **13 consecutive months**, shown full-width and
full-height (the grid scrolls internally, both axes). The window opens on the
**current month as the leftmost column**, with the 12 following months to its
right; ‹ slides back into history (the current month becomes the 2nd column,
then the 3rd, …), › slides forward into the future. Each month column has
three sub-columns per envelope:

- **Budgetisé** — the monthly budget value, typed directly in the grid; the
  month is saved automatically when an input loses focus (no save button).
- **Dépenses** — the sum of the month's expense transactions (negative).
- **Solde** — the remaining not-used budget, carried over month to month
  (YNAB chain: `balance(m) = balance(m−1) + budgetisé(m) − dépenses(m)`).

Each month header shows its totals, its Ready-to-Assign (RTA may go negative —
the app alerts you but **never blocks you**, the golden rule), and a carry-over
icon button that reuses last month's budget values as this month's behind a
small confirm/cancel dialog (confirming saves immediately). To move money
between envelopes, edit the values by hand (subtract from one envelope, add to
another); each affected month saves itself on blur. The Solde column keeps
amount + currency symbol on one line.

### 4. Tableau de bord (`/`)

Current month at a glance: Ready to Assign (with a visual alert if negative),
balance of every account (negative balances shown in red), month selector
(previous/next).

### 5. Rapport (`/rapport`)

Simple report: expenses per envelope over a custom period `[from, to]`, with
totals. Computed in the browser from the transactions list.

### 6. Registre d'un compte (`/compte/:id`)

Cliquez un compte dans la barre latérale pour ouvrir son registre : c'est le point
d'entrée principal pour saisir les transactions (les menus « Transactions » et
« Saisie » ont été supprimés).

- **Barre d'outils** : recherche texte (bénéficiaire / note) et filtre de dates
  (ce mois-ci, mois dernier, cette année), calculés dans le navigateur ; ils ne
  changent pas les soldes du pied de page.
- **Édition en place** : cliquez une cellule (date, bénéficiaire, note, montant,
  enveloppe) pour l'éditer directement ; Entrée ou perte de focus enregistre
  (PATCH), Échap annule. La cellule « Enveloppe » permet aussi de changer le type
  (dépense / revenu / transfert) ; un transfert exige un compte destination
  différent du compte source.
- **+ Ajouter une transaction** : le bouton en bas de registre ouvre une ligne
  éditable (type, date, montant, enveloppe ou destination, bénéficiaire, note).
- **Suppression** : l'icône corbeille d'une ligne demande confirmation avant un
  soft delete (le budget du mois est recalculé).
- **Colonne « R »** (réglée / non réglée) et pied de page « Solde réglé +
  Non réglées = Solde travail » avec un bouton de réconciliation qui marque
  toutes les transactions non réglées comme réglées.
- Les montants se saisissent en valeur positive — le backend applique la
  convention de signe (dépense négative, revenu positif).

### 7. Import d'un export YNAB4

Le registre YNAB4 (CSV tabulé, UTF-8 BOM, montants français) s'importe via
`POST /api/import/ynab4/register` (corps `{ "text": <contenu du CSV> }`). Le
classement des comptes (dans le budget / hors budget / clôturés) vient des listes
`.env` ci-dessus ; les transferts miroirs sont fusionnés et les ré-imports sont
dédupliqués par empreinte (aucun doublon).

### 8. Import d'un relevé bancaire LCL

Le registre d'un compte (`/compte/:id`) permet d'importer un relevé bancaire LCL
(export CSV : séparateur `;`, décimale française `1234,56`, UTF-8 BOM, lignes de
solde ouverture/clôture encadrant les transactions) :

- **« Importer un relevé »** (barre d'outils du registre) : sélectionnez le fichier
  exporté. L'import est **atomique** (une seule transaction SQLite) et **idempotent**
  (ré-importer le même relevé n'ajoute pas de doublon : les lignes déjà présentes sont
  apparier). Un avertissement non bloquant s'affiche si l'identifiant bancaire du
  compte (`bank_id`) diffère de celui du fichier.
- **Appariement automatique** : une ligne du fichier est rapprochée d'une transaction
  existante du même compte si **montant identique + date à ±3 jours + libellé proche**.
  En cas d'appariement, la transaction existante est mise à jour (bénéficiaire/note
  vides complétés, jamais écrasés) et marquée **réglée**.
- **Lignes créées** : les lignes sans correspondance sont créées comme dépenses
  **non classées** et **non réglées**, avec le badge **« à classer »** tant qu'aucune
  enveloppe ne leur est assignée.
- **Fusion manuelle** : cochez exactement **une transaction existante + une ligne
  importée** (colonnes de sélection), puis **« Fusionner »**. La transaction existante
  conserve son enveloppe et devient réglée ; la ligne importée est supprimée (soft).
- **Identifiant bancaire** (`bank_id`) : champ optionnel du compte (page Comptes,
  éditable en place), utilisé pour l'avertissement doux à l'import.

## Architecture (for contributors)

Hexagonal architecture in `backend/`: `domain/` (pure business logic, no
external dependencies) ← `application/` (use cases, ports) ← `infrastructure/`
(SQLite repositories) and `presentation/` (Fastify HTTP layer). Amounts are
always integers in cents (`*_mins`) — never floats. Frontend: Vue 3
Composition API, Pinia, Vite, in `frontend/`.