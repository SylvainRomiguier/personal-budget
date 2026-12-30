# Spécifications — Personal Budget

> Version : 2.1
> Date : 2026-12-26
> Auteur : Sylvain + assistant Pi
> Statut : v1.0 validée puis implémentée ; **v2.0 aligne le document sur l'état réellement
> implémenté** de l'application (routeurs, schéma, écrans, imports) pour servir de référence
> aux futures implémentations.
> Documents liés : `SPEC.md` (spec du changement « registre CRUD » — C1..C4),
> `.work/todo.md` (checklist de reprise de session),
> `../personal-budget-templates/*.png` (designs de référence YNAB4)

## 1. Vision

**Personal Budget** est une application web personnelle de gestion de budget inspirée de YNAB,
utilisant la méthodologie du budget à enveloppes ("zero-based budgeting"). L'application
fonctionne **entièrement en local**, sans déploiement web ni dépendance externe : les données
restent sur la machine de l'utilisateur. Elle se veut le **remplacement de YNAB4 desktop**
(même chrome visuel : barre latérale bleue YNAB4, registre de compte, barre de mois).

**Philosophie (les 4 règles YNAB) :**
1. Affecter chaque euro à une enveloppe *avant* de le dépenser
2. S'adapter quand la réalité frappe (déplacer l'argent entre enveloppes)
3. Vieillir l'argent (chaque euro atteint 30+ jours d'âge)
4. Vivre avec le revenu du mois précédent

## 2. Utilisateurs et périmètre

- **Utilisateur unique** : Sylvain (pas de multi-comptes, pas d'authentification)
- **Devise unique** : EUR
- **Langue de l'interface** : français
- **Usage** : local uniquement (localhost), offline-first, aucune synchronisation cloud,
  aucun appel réseau requis au runtime
- **Période budgétaire** : mois civil (du 1er au dernier jour du mois)

## 3. Contraintes techniques

| Aspect | Décision |
|---|---|
| Frontend | Vue 3 (Composition API, `<script setup>`, Vite, Pinia pour l'état, vue-router) |
| Backend | Node.js (≥ 22) + Fastify |
| Persistance | SQLite (pilote `better-sqlite3`, synchronouse) |
| Architecture | **Hexagonal (ports & adapters)** — voir §3.1, gardée par un test |
| Déploiement | Aucun — application locale uniquement |
| Mode | Offline-first |
| Devise | EUR uniquement — montants stockés en **centimes (entiers)**, jamais de flottants |
| Monorepo | npm workspaces : `backend/` + `frontend/` (scripts racine : dev, test, lint/typecheck, build) |

### 3.1 Architecture hexagonale

Le backend suit une architecture hexagonale stricte : le domaine ne connaît ni Fastify ni SQLite.
**Un test de garde** (`backend/test/domain/architecture.test.ts`)vérifie que `domain/` et
`application/` n'importent aucune dépendance externe (fastify, better-sqlite3, vue, zod).

```
backend/src/
├── domain/                      # Cœur métier pur — aucune dépendance externe
│   ├── entities.ts              # Account, Category, CategoryGroup, Transaction
│   ├── value-objects/           # mins.ts (Mins, signedAmount), month-period.ts
│   ├── services/                # budget-service, transfer-service (assertValidTransfer)
│   └── errors.ts                # InvalidInputError, BusinessRuleError, NotFoundError
├── application/
│   ├── ports/                   # in.ts (cas d'usage), out.ts (repositories)
│   ├── usecases/                # account-, budget-, group-category-, transaction-use-cases
│   └── import/                  # ynab4-register-parser, ynab4-import-service, account-classification
├── infrastructure/sqlite/        # database.ts, migrations.ts, repositories/
└── presentation/                # http/routes.ts + http/error-mapper.ts, validation/schemas.ts (Zod)
```

```
frontend/src/
├── api/            # client.ts (fetch JSON + ApiError), types.ts (types miroir snake_case)
├── stores/budget.ts  # Pinia : état global + passerelles API + rafraîchissement
├── views/          # DashboardView, BudgetView, AccountsView, RegisterView, ReportView
├── components/     # AppSidebar (rail bleu YNAB4), IconAction (icônes inline)
├── utils/          # money.ts (formatMins/parseAmountInput, entiers), dates.ts, balance.ts
└── router.ts
```

**Règles :**
- `domain/` n'importe rien d'externes ; `application/` ne dépend que de `domain/` ;
  `infrastructure/` et `presentation/` implémentent les ports.
- Le frontend communique avec le backend **uniquement** via l'API HTTP locale (§6) ;
  les mutations passent par les actions du store Pinia (jamais de `fetch` dans un composant).
- Convention TS ESM : les imports portent l'extension `.js` (résolue vers les sources `.ts`
  par Vite, `moduleResolution: Bundler`).

### 3.2 Frontend (état actuel)

- SPA Vue 3 servie en production par le process Fastify (`@fastify/static`, build Vite) ;
  en développement : Vite dev server avec proxy `/api`.
- Navigation = barre latérale YNAB4 bleue (`AppSidebar.vue`) : liens globaux + sections
  « Comptes du budget / hors budget / clôturés » avec totaux + « Ajouter un compte ».
- **Routes actuelles** : `/` (Tableau de bord), `/budget` (Budget mensuel),
  `/comptes` (Comptes & enveloppes), `/compte/:id` (Registre d'un compte),
  `/rapport` (Rapport) ; un catch-all renvoie vers `/`.
- **Routes supprimées** (SPEC.md C1) : `/saisie` et `/transactions` — leur saisie/filtrage
  est absorbé par le registre `/compte/:id`.
- État global : Pinia (`stores/budget.ts`) — comptes, groupes, enveloppes, transactions,
  mois sélectionné, budget, ready-to-assign ; erreurs/info exposées en refs (`store.error`,
  `store.info`) affichées par les vues via `.alert`.

## 4. Modèle de données

### 4.1 Principes

- **Montants en centimes** : colonnes `*_mins` INTEGER. 12,34 € → `1234`.
  Convention de signe (FR-02/A3) : dépenses stockées en **négatif**, revenus en positif,
  transferts en positif avec `type='transfer'`. L'UI saisit toujours une **grandeur positive** ;
  le backend applique le signe (`signedAmount(type, magnitude)`).
- **Transfert = une seule ligne** (`type='transfer'`, `transfer_account_id` renseigné), pas de
  paire miroir en base ; le frontend dérive la contribution aux deux comptes
  (`contribution()` dans `RegisterView.vue`, `utils/balance.ts` pour les soldes).
- **Le budget est mensuel** : allocations par enveloppe et par mois civil
  (`budget_allocations`, UNIQUE(category_id, month)).
- **Comptes** : solde = `opening_balance_mins` + Σ transactions ; un solde négatif est autorisé
  (prêt, découvert). `on_budget` distingue comptes du budget / hors budget ; `closed_at` =
  clôture (soft delete).
- **Soft deletes** : `deleted_at` sur transactions (UC-12), `closed_at` sur comptes ;
  `deleted_at` sur groupes/enveloppes.
- **Drapeaux YNAB4** : `accounts.on_budget` (0/1), `transactions.cleared` (0/1 ;
  saisie manuelle = non réglée par défaut, import = réglé selon le fichier).

### 4.2 Schéma SQLite effectif (migrations v1→v9 cumulées)

```sql
CREATE TABLE category_groups (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL, deleted_at TEXT
);
CREATE TABLE categories (
  id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES category_groups(id),
  name TEXT NOT NULL, position INTEGER NOT NULL, deleted_at TEXT
);
CREATE TABLE accounts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  opening_balance_mins INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL,
  closed_at TEXT,
  on_budget INTEGER NOT NULL DEFAULT 1,           -- v3
  bank_id TEXT                                    -- v7 (référence du compte côté banque, optionnelle)
);
CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  category_id TEXT REFERENCES categories(id),
  transfer_account_id TEXT REFERENCES accounts(id),
  date TEXT NOT NULL,                              -- ISO 8601 YYYY-MM-DD
  amount_mins INTEGER NOT NULL,                      -- centimes signés
  type TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  note TEXT,
  deleted_at TEXT,                                    -- soft delete (v1, note A1)
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  payee TEXT,                                         -- v2 (CR-2 FR-10)
  cleared INTEGER NOT NULL DEFAULT 0,                 -- v3
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','bank','reconciliation')),  -- v7, étendue v9
  reconciled INTEGER NOT NULL DEFAULT 0               -- v9 (cadenas de réconciliation, indicatif)
);
CREATE INDEX idx_transactions_date ON transactions(date);
CREATE INDEX idx_transactions_account ON transactions(account_id);
CREATE INDEX idx_transactions_category ON transactions(category_id);
CREATE TABLE budget_allocations (
  id TEXT PRIMARY KEY, category_id TEXT NOT NULL REFERENCES categories(id),
  month TEXT NOT NULL, allocated_mins INTEGER NOT NULL, UNIQUE(category_id, month)
);
-- v4 : déduplication des imports
CREATE TABLE imported_transactions (
  id TEXT PRIMARY KEY, batch_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
  transaction_id TEXT REFERENCES transactions(id), UNIQUE(batch_id, fingerprint)
);
CREATE INDEX idx_imported_fingerprint ON imported_transactions(fingerprint);
-- v6 : snapshot « Category Balance » de l'export Budget YNAB4
CREATE TABLE category_balances (
  id TEXT PRIMARY KEY, category_id TEXT NOT NULL REFERENCES categories(id),
  month TEXT NOT NULL, balance_mins INTEGER NOT NULL, UNIQUE(category_id, month)
);
-- v8 : éclat YNAB4 (« Split (multiple categories)… ») — sous-lignes d'une transaction parente
CREATE TABLE transaction_splits (
  id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL REFERENCES transactions(id),
  position INTEGER NOT NULL, category_id TEXT REFERENCES categories(id),
  transfer_account_id TEXT REFERENCES accounts(id), payee TEXT,
  amount_mins INTEGER NOT NULL            -- centimes signés, même convention que la parente (FR-02)
);                                              -- Σ amount_mins == montant de la parente (R1, bloquant)
CREATE INDEX idx_splits_transaction ON transaction_splits(transaction_id);
```

`MIGRATIONS` dans `infrastructure/sqlite/migrations.ts` : [001 initial, 002 payee,
003 ynab4 flags, 004 imported_transactions, 005 imported_dedup_scope, 006 category_balances,
007 bank_reconciliation, 008 transaction_splits, 009 account_reconciliation]. **`recurring_rules` (transactions récurrentes) n'est PAS créé** —
planifié U6 (voir §7).

### 4.3 Historique des migrations (journal)

- **v1** : schéma initial (§4.2 sans payee/on_budget/cleared) ; `transactions.deleted_at` ajouté
  dès v1 (UC-12 exige un soft delete).
- **v2** : `transactions.payee`.
- **v3** : `accounts.on_budget`, `transactions.cleared` (clone YNAB4).
- **v4** : `imported_transactions` (dédup inter-imports par empreinte sha256 de
  `date|accountId|amount|note`).
- **v5** : rescopage de la déduplication des imports (`imported_transactions` recréée,
  index `fingerprint`).
- **v6** : `category_balances` (snapshot de la colonne « Category Balance » de l'export
  Budget YNAB4. Règle d'affichage de la colonne SOLDE : les mois **passés** (< mois
  courant) affichent le snapshot importé tel quel ; le mois courant et au-delà utilisent
  la chaîne carry-over calculée, prolongée depuis le dernier mois snapshot — un export
  YNAB4 peut contenir des mois futurs planifiés, ils sont ignorés pour l'affichage).
- **v7** : `accounts.bank_id` + `transactions.source` (import d'un relevé bancaire LCL
  et réconciliation — voir §9).
- **v8** : `transaction_splits` + index `idx_splits_transaction` (éclat YNAB4 « Split
  (multiple categories)… » : sous-lignes Σ == montant de la parente, règles R1–R6 —
  voir UC-17 et SPEC.md v2.0).
- **v9** : réconciliation d'un compte (SPEC.md v3.0) — `transactions.reconciled` (cadenas
  persisté, indicatif uniquement) + CHECK `source` étendu à `'reconciliation'`. SQLite ne
  permettant pas de modifier un CHECK, la table `transactions` est reconstruite
  (même pattern que v5) : copie vers `transactions_v9`, tables enfants détachées puis
  recréées, `RENAME` en place.

## 5. Cas d'usage métier

| # | Cas d'usage | Règles métier | État |
|---|---|---|---|
| UC-01 | Créer/renommer/clôturer un compte | Solde initial en centimes ; clôture = soft delete | ✅ |
| UC-02 | Créer/renommer/supprimer un groupe | Suppression en cascade des enveloppes (soft) | ✅ |
| UC-03 | Créer/renommer/supprimer une enveloppe | Dans un groupe ; suppression soft | ✅ |
| UC-04 | Enregistrer une dépense | Débite le compte, consomme l'allocation du mois ; enveloppe requise si compte on-budget | ✅ |
| UC-05 | Enregistrer un revenu | Crédite le compte ; augmente le Ready to Assign du mois | ✅ |
| UC-06 | Enregistrer un transfert | Deux comptes différents ; enveloppe **optionnelle** toute direction (décision 2026-12-30, SPEC-transfer-envelope TE-1→TE-6) ; une seule ligne | ✅ |
| UC-07 | Allouer le budget du mois | Répartir le RTA entre enveloppes (PUT global du mois) | ✅ |
| UC-08 | Déplacer de l'argent entre enveloppes | Ajuste les allocations (édition inline du Budget) | ✅ |
| UC-09 | Voir le budget du mois | Alloué / dépensé / restant par enveloppe ; RTA | ✅ |
| UC-10 | Voir le solde de chaque compte | Solde initial + Σ transactions | ✅ |
| UC-11 | Lister/filtrer les transactions | `?account_id=&category_id=&from=&to=&type=&q=` | ✅ |
| UC-12 | Supprimer une transaction | Soft delete ; répercute sur le budget du mois | ✅ |
| UC-13 | Importer un registre YNAB4 | `POST /api/import/ynab4/register` ; classement par `.env` ; dédup par empreinte ; miroirs de transferts fusionnés | ✅ |
| UC-14 | Opérations du registre `/compte/:id` | Édition en place cellule par cellule, brouillon de création, suppression confirmée, bascule cleared, réconciliation | ✅ (SPEC.md C1–C4) |
| UC-15 | Importer un relevé bancaire LCL | `POST /api/import/bank-lcl` ; appariement auto (montant + date ±3 j + libellé) ; atomique et idempotent ; apparié ⇒ réglé, non apparié ⇒ « à classer » | ✅ |
| UC-16 | Fusionner manuellement une ligne importée | `POST /api/transactions/merge` ; exactement 1 `manual` + 1 `bank`, même compte ; keep garde l'enveloppe et devient réglé, merge soft-deleté | ✅ |
| UC-17 | Éclater une transaction (« Split (multiple categories)… ») | `splits` sur POST/PATCH `/api/transactions` ; **R1** Σ sous-lignes == montant parent (bloquant) ; **R2** sous-ligne = compte de transfert XOR bénéficiaire ; **R3** sous-ligne de dépense d'un compte on-budget exige une enveloppe ; **R4** compte de transfert sous-ligne valide ; **R5** l'import YNAB4 ne crée jamais d'éclat ; **R6** pour une parente de type transfert, le compte de transfert des sous-lignes == celui de la parente. Le BudgetView agrège par sous-ligne ; les soldes de comptes utilisent la parente. **Avertissement unifié** : toute dépense d'un compte du budget sans enveloppe (source `bank` comme `manual`) porte le badge « ⚠ à classer » + accent de ligne ; une sous-ligne d'éclat sans enveloppe porte le même signal (badge + message global en pied) | ✅ |

**Règle d'or** : l'« À budgéter » (Ready to Assign) du mois M = `income_this(M) + income_next(M−1)` − Σ alloué(M),
soit les revenus catégorisés « Income:Available this month » de M plus ceux « Income:Available next month »
de M−1 (base YNAB4, décision 2026-12-24). **Un revenu non catégorisé dans ces deux enveloppes n'est pas
compté.** Il peut être négatif — l'application **alerte** mais ne bloque jamais.
(`totals.income_mins` de `GET /api/budget/:month` reste la somme de tous les revenus du mois — inchangé.)

## 6. API HTTP

Préfixe `/api`. JSON snake_case. Montants en centimes (`*_mins`). Dates ISO 8601.

| Méthode | Route | Cas d'usage |
|---|---|---|
| GET | `/api/accounts?include_closed=true` | UC-10, UC-01 |
| POST | `/api/accounts` | UC-01 |
| PATCH | `/api/accounts/:id` | UC-01 |
| DELETE | `/api/accounts/:id` | UC-01 (clôture soft) |
| GET | `/api/groups?include_deleted=` | UC-02 |
| POST | `/api/groups` | UC-02 |
| PATCH | `/api/groups/:id` | UC-02 |
| DELETE | `/api/groups/:id` | UC-02 |
| GET | `/api/categories?group_id=&include_deleted=` | UC-03 |
| POST | `/api/categories` | UC-03 |
| PATCH | `/api/categories/:id` | UC-03 |
| DELETE | `/api/categories/:id` | UC-03 |
| GET | `/api/transactions?account_id=&category_id=&from=&to=&type=&q=` | UC-11 |
| POST | `/api/transactions` | UC-04/05/06 |
| PATCH | `/api/transactions/:id` | UC-04/05/06 (champs partiels ; `transfer_account_id` inchangé si absent) |
| DELETE | `/api/transactions/:id` | UC-12 |
| GET | `/api/budget/:month` (`YYYY-MM`) | UC-09 |
| PUT | `/api/budget/:month/allocations` | UC-07/08 |
| GET | `/api/ready-to-assign/:month` | UC-09 |
| POST | `/api/import/ynab4/register` | UC-13 (corps `{ "text": <CSV tabulé> }`, limite 64 Mo) |
| POST | `/api/import/bank-lcl` | UC-15 (corps `{ "account_id", "text": <CSV LCL> }` ; appariement montant+date+libellé, atomique et idempotent) |
| POST | `/api/transactions/merge` | UC-16 (corps `{ "keep_id", "merge_id" }` ; exactement 1 `manual` + 1 `bank`, même compte) |
| POST | `/api/accounts/:id/reconcile` | Réconciliation (SPEC.md v3.0) : corps `{ "date", "balance_mins" }` → `{ "adjustment": transaction \| null, "difference_mins" }` ; ajustement si écart, cadenas sur les réglées |

**Conventions d'erreur** : `{"error": {"code": "...", "message": "..."}}` ;
400 `validation` (InvalidInputError / parsing), 404 `not_found`,
422 `business_rule`-like (`err.code` métier : `unknown_account`, `unknown_category`,
`expense_without_category`, `transfer_target_required`, `same_account_transfer`, `merge_invalid`), 500 `internal`.

## 7. État actuel de l'application (map pour futurs agents)

### 7.1 Écrans

| Route | Vue | Contenu |
|---|---|---|
| `/` | `DashboardView` | Carte « À budgéter » (base YNAB4 `this(M)+next(M−1)`, alerte si négatif), solde de chaque compte (rouge si négatif), sélecteur de mois |
| `/budget` | `BudgetView` | Grille glissante 13 mois ; par enveloppe : Budgetisé (édition inline, save on blur) / Dépenses / Solde chaîné ; carry-over modal ; groupes repliables ; libellés tronqués en ellipse (`:title` = nom complet) ; bouton « Densité » partagé avec le registre (`pb.density`) |
| `/comptes` | `AccountsView` | CRUD comptes (renommer, clôturer), groupes, enveloppes ; actions en icônes ; **`bank_id` éditable** (création + click-to-edit) |
| `/compte/:id` | `RegisterView` | Registre YNAB4 : toolbar recherche + filtre dates, édition en place cellule par cellule, brouillon « + Ajouter une transaction », suppression confirmée, colonne réglée, pied « Solde réglé + Non réglées = Solde travail » + réconciliation ; **import relevé bancaire LCL** (bouton + rapport), badge « à classer », colonne de sélection + « Fusionner » ; bénéficiaire en combobox fuzzy en **saisie libre** (suggestions = bénéficiaires connus, dédup normalisée, tri `fr`) ; densité partagée avec le budget (`pb.density`, migration depuis `pb.register.density`) ; **éclat YNAB4** : option « Split (multiple categories)… » dans le dropdown enveloppe du brouillon (`SplitEditor.vue`), ligne parente dépliable ▸/▾ avec sous-lignes en lecture + édition en place |
| `/rapport` | `ReportView` | Dépenses par enveloppe sur période `[from, to]` personnalisée, avec totaux |

### 7.2 Store Pinia (`stores/budget.ts`)

État : `accounts`, `allAccounts` (inclut clôturés), `groups`, `categories`, `transactions`,
`month`, `budget`, `readyToAssign`, `denseMode` (densité partagée registre/budget, persistée
`pb.density`), `error`, `info`. Getters : `openAccounts`, `activeCategories`.
Actions : `init`, `setMonth`, `loadMonthData`, `loadTransactions`, `addTransaction`,
`updateTransaction`, `removeTransaction`, `createAccount`, `updateAccount`, `closeAccount`,
`createGroup`, `renameGroup`, `deleteGroup`, `createCategory`, `renameCategory`,
`deleteCategory`, `saveAllocations`, `importBankFile`, `mergeTransactions`. Chaque action de
mutation recharge transactions + données du mois (soldes sidebar et Budget toujours à jour).

### 7.3 Tests

- **Backend** : 13 fichiers / 113 tests — domaine pur (money, month-period, budget-service,
  transfer-service, transaction-matcher, **architecture** = garde hexagonale) ; application
  (lcl-bank-parser) ; intégration (api, repositories, import, bank-import) contre SQLite
  `:memory:` ; fixtures `test/fixtures/ynab4-register-sample.tsv` + `lcl-sample.csv`.
- **Frontend** : 12 fichiers / 79 tests — vitest + happy-dom + @vue/test-utils ; le client API
  est mocké (`vi.mock('../src/api/client.js')`) et `vue-router` pour les vues routées.
- Commandes : `npm test` (backend puis frontend), `npm run typecheck` (= lint : tsc + vue-tsc),
  `npm run build`, `npm run dev`.

### 7.4 Configuration

`.env` (gitignoré, example suivi) : `YNAB4_ON_BUDGET_ACCOUNTS`, `YNAB4_OFF_BUDGET_ACCOUNTS`,
`YNAB4_CLOSED_ACCOUNTS` — listes de noms exacts pour classer les comptes à l'import (UC-13).

### 7.5 Roadmap

- [x] v1 cœur YNAB (UC-01..12), import YNAB4 (U2), chrome YNAB4 (U3/U4), registre (U5 + SPEC.md)
- [ ] **U6** : transactions récurrentes (`recurring_rules` non créé) + enrichissement Rapports
- [ ] v3 : objectifs par enveloppe, graphiques, simulateur de prêt, sandbox — non démarrés

### 7.6 Conventions pour contributeurs (agents)

- UI en **français** ; commentaires de code portant les identifiants UC-xx / FR-xx / CR-x /
  AC-xx / U# pour la traçabilité spec↔code.
- Montants : entiers uniquement (`parseAmountInput` / `formatMins`), jamais de flottant.
- Mutations via le store, jamais de fetch direct dans une vue ; erreurs affichées via
  `store.error` / `store.info` (classes globales `.alert` d'`App.vue`).
- Styles : classes globales d'`App.vue` (`.card`, `.modal-backdrop`, `.icon-btn`, `.alert`,
  `.badge`, `.muted`, boutons) + `<style scoped>` par vue ; palette YNAB4 (sidebar `#1a6f8e`).
  **Exception enregistrée (régression densité 2026-12-25)** : un `<style scoped>` ne joint PAS
  les éléments rendus par un composant fils ( TransactionRow / DraftRow / SplitEditor n'ont pas
  l'attribut `data-v` de la vue parente) ; `RegisterView.vue` porte donc un bloc `<style>`
  non scopé (classes préfixées `table.register` / `.register-*`). Pour toute règle visant des
  cellules de composant fils, utiliser `:deep()` ou un bloc non scopé.
- Imports avec extension `.js` (convention TS ESM du dépôt).
- Toute nouvelle route frontend passe par `router.ts` ; les routes inconnues redirectionnent
  vers `/` (catch-all).

## 8. Hors périmètre

- Multi-utilisateurs / partage de budget
- Import bancaire direct (connexion API banque)
- Multi-devises
- Mobile natif (responsive web suffit)
- Authentification / chiffrement (données locales, machine unique)
- Comptes de crédit dédiés (un solde négatif sur un compte courant/hypothèque/prêt est
  simplement autorisé)

## 9. Journal des décisions

| Date | Décision |
|---|---|
| 2026-12-13 | v0.1 — création du document, choix Vue 3 + SQLite, local-only, EUR, UI français |
| 2026-12-13 | v0.2 — backend Node + Fastify en architecture hexagonale ; période budgétaire = mois civil ; pas de comptes de crédit (soldes négatifs autorisés sur tout compte) ; nom : **Personal Budget** ; implémentation déléguée à une software factory |
| 2026-12-13 | v1.0 — validation finale : convention de signe (dépenses négatives, revenus positifs, transferts = type dédié) ; RTA peut être négatif (alerte sans blocage) ; spécifications figées pour l'implémentation v1 |
| 2026-12-19 | v3 données — YNAB4 : drapeaux on_budget/cleared (migration v3) + imported_transactions (v4) ; import du registre CSV avec classement par `.env` ; chrome YNAB4 (sidebar, registre /compte/:id, barre de mois) |
| 2026-12-22 | v7 données — import d'un relevé bancaire LCL + réconciliation (migration v7 : `accounts.bank_id`, `transactions.source`) : appariement auto montant+date+libellé (±3 j), fusion manuelle (1 `manual` + 1 `bank`), règle « enveloppe ⇒ réglée », import atomique et idempotent, avertissement doux sur `bank_id` ; le format LCL (séparateur `;`, décimale française, UTF-8 BOM) est figé pour l'instant |
| 2026-12-19 | v2.0 doc — SPEC.md « registre CRUD » implémenté (C1–C4) : édition en place cellule par cellule, brouillon de création, suppression confirmée, toolbar recherche+dates sur `/compte/:id` ; menus « Transactions » et « Saisie » supprimés (routes → `/`) ; README mis à jour ; backend inchangé |
| 2026-12-25 | v8 données + éclat YNAB4 (migration v8 `transaction_splits`) : workflow « Split (multiple categories)… » du registre YNAB4 — dropdown enveloppe du brouillon propose l'option sentinelle, `SplitEditor.vue` édite les sous-lignes (bénéficiaire XOR compte de transfert, enveloppe par sous-ligne, Σ bloquant R1), le registre déplie la parente ▸/▾, le BudgetView agrège par sous-ligne ; règles R1–R6 (SPEC.md v2.0, UC-17) ; import/export YNAB4 hors périmètre (R5) |
| 2026-12-25 | Régression densité registre corrigée : le bloc `<style>` de `RegisterView.vue` passe de scopé à non scopé — depuis l'isolation des lignes en composants fils (3335d74), les règles ciblant les `td` du registre (densité, colonnes sticky, survol, badges) étaient mortes côté navigateur ; vérifié au navigateur réel via CDP (Chrome headless) : padding 3px/13.6px en dense ↔ 8px/16px en normal, persistance `pb.density` OK |
| 2026-12-26 | v9 données — réconciliation d'un compte façon YNAB (SPEC.md v3.0) : modale registre (date + solde cible + « utilisez ce montant »), transaction d'ajustement (`source='reconciliation'`, dépense/revenu selon le signe de l'écart, FR-02) créée uniquement si le solde saisi diffère du solde réglé (opening + Σ réglées, B1) ; cadenas `reconciled` persisté, indicatif (ne bloque rien) ; les non réglées restent telles quelles ; enveloppe du revenu optionnelle (FR-11 inchangée), celle de la dépense d'ajustement exigée par FR-10 mais création non bloquée (badge « à classer » + alerte UI) ; migration v9 par reconstruction de la table `transactions` |
| 2026-12-25 | Avertissement « à classer » unifié : le signal (badge ⚠ + accent de ligne) ne dépend plus de la source (`bank` = `manual`) — toute dépense d'un compte du budget sans enveloppe est signalée ; les sous-lignes d'éclat sans enveloppe (compte du budget) portent le même badge + un message global en pied de ligne (`IconAction name="warn"`) |
| 2026-12-24 | SPEC.md v1.1 — 4 capacités : bénéficiaire fuzzy en saisie libre (suggestions dédupliquées normalisées, tri `fr`) ; densité partagée registre/budget (`pb.density`, migration silencieuse depuis `pb.register.density`) ; libellés enveloppe/groupe tronqués en ellipse avec `:title` complet ; « À budgéter » (ex-Ready to Assign) sur base YNAB4 `income_this(M)+income_next(M−1)`, revenus non catégorisés exclus (`envelopeIncomeMins` exposé au use case ; `totals.income_mins` inchangé) |
| 2026-12-30 | SPEC-transfer-envelope v1.0 — enveloppe optionnelle sur les transferts, toute direction (décisions Sylvain) : le registre édite et affiche l'enveloppe d'un transfert existant (`TransactionRow.vue` : combobox enveloppe + destination, patch ne fige plus `category_id` à null, affichage « → compte · enveloppe » dans les deux registres) ; backend/moteur inchangés (support déjà validé : transferts catégorisés comptés en Outflows depuis l'export YNAB4) ; régressions API (POST/PATCH conservent l'enveloppe, inconnue 422, retrait par null) + cas budget exact (on-budget → hors-budget = +montant) ; UC-06 corrigé |
## 10. Design — glass « Mindora » (frontend uniquement)

Restyle visuel sans aucun changement de comportement, de route, de store ou de contrat API
(specs éphémères `SPEC-glass-*.md`, modules `glass-tokens` → `glass-components` → `glass-views`).

- **Thème clair uniquement** : le store de thème sombre (`stores/theme.ts`) et le toggle
  du sidebar ont été supprimés ; aucune clé `data-theme` ne subsiste dans le frontend.
- **Scène** : dégradé CSS-only appliqué à `.app` (`background-attachment: fixed`, fallback
  `--paper` sur `body`) — aucun asset image. Polices Inter (titres) + DM Sans (corps)
  via Google Fonts CDN, fallback système.
- **Palette** (kit Mindora) : `--sage` `#5E8B7E`, `--sage-deep` `#4A7265` (primaire —
  contraste blanc 5,40:1 ; `--sage` seul = 3,84:1), `--sky` `#A7C7E7`, `--slate`
  `#2F3E46`, `--slate-soft` `#5C6E78`, `--paper` `#F1F5F4`, `--rose` `#E8AEB7`
  (décoratif uniquement, jamais danger/erreur). `--danger` reste `#B3261E`.
- **Tokens glass** (`App.vue` `:root`) : `--glass-bg` 55 %, `--glass-bg-strong` 78 %,
  `--glass-bg-deep` (rail), `--glass-border`, `--glass-blur` 14 px, `--glass-radius`
  16 px / `--glass-radius-lg` 20 px, ombres `--glass-shadow` / `--glass-shadow-sm`.
  Fallback `@supports not (backdrop-filter: …)` opaque ; `prefers-reduced-motion`
  désactive transitions/animations du verre.
- **Adaptation lisibilité** : cartes, modales, rail, onglets et barres d'outils en verre ;
  les grilles denses (`RegisterView`, `BudgetView`) restent quasi opaques
  (`color-mix(in srgb, var(--card) 92%, transparent)`, **aucun `backdrop-filter` sur les
  lignes/cellules**), en-têtes collants en `--glass-bg-strong` (Register) ou chrome
  `--chrome` (mois du Budget) ; le panneau `--ynab-panel` des Rapports est conservé.
  Le `<style>` non scopé de `RegisterView.vue` est conservé.
- **Noms de tokens sémantiques inchangés** (`--bg`, `--card`, `--text`, `--muted`,
  `--accent`, `--danger`, `*-tint`, `--ynab-*`…) : seuls leurs valeurs ont été remappées.
  Les couleurs de séries du graphique de valeur nette (`--ynab-*`) sont inchangées.
