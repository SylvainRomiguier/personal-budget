# Spécifications — Personal Budget

> Version : 1.0
> Date : 2026-12-13
> Auteur : Sylvain + assistant Pi
> Statut : **spécifications validées** — prêtes pour la software factory (v1)

## 1. Vision

**Personal Budget** est une application web personnelle de gestion de budget inspirée de YNAB,
utilisant la méthodologie du budget à enveloppes ("zero-based budgeting"). L'application
fonctionne **entièrement en local**, sans déploiement web ni dépendance externe : les données
restent sur la machine de l'utilisateur.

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
| Frontend | Vue 3 (Composition API, `<script setup>`, Vite, Pinia pour l'état) |
| Backend | Node.js + Fastify |
| Persistance | SQLite (pilote `better-sqlite3`, synchronouse) |
| Architecture | **Hexagonal (ports & adapters)** — voir §4 |
| Déploiement | Aucun — application locale uniquement |
| Mode | Offline-first |
| Devise | EUR uniquement — montants stockés en **centimes (entiers)**, jamais de flottants |

### 3.1 Architecture hexagonale

Le backend suit une architecture hexagonale stricte : le domaine ne connaît ni Fastify ni SQLite.

```
src/
├── domain/                  # Cœur métier — aucune dépendance externe
│   ├── entities/            # Account, Category, CategoryGroup, Transaction, BudgetMonth
│   ├── value-objects/       # Money (centimes entiers), MonthPeriod, CategoryId...
│   ├── services/            # BudgetService, TransferService, RecurrenceService
│   └── errors/              # Errors métier (InsufficientFunds, UnknownCategory...)
├── application/             # Ports (interfaces) + cas d'usage
│   ├── ports/
│   │   ├── in/              # Use cases : CreateTransaction, AssignBudget, MoveMoney...
│   │   └── out/             # Repositories interfaces : TransactionRepository, ...
│   └── usecases/            # Implémentation des cas d'usage
├── infrastructure/          # Adapters pilotés (driven)
│   ├── sqlite/              # Implémentation SQLite des repositories + migrations
│   └── csv/                 # Import CSV (v2)
└── presentation/            # Adapters pilotes (driving)
    ├── http/                # Routes Fastify (minces : validation → use case → réponse)
    └── validation/          # Schémas de validation des payloads (ex: TypeBox/Zod)
```

**Règles :**
- `domain/` n'importe rien d'externes (pas Fastify, pas better-sqlite3, pas Vue)
- `application/` ne dépend que de `domain/`
- `infrastructure/` et `presentation/` implémentent les ports définis en `application/`
- Le frontend Vue communique avec le backend **uniquement** via l'API HTTP locale (§6)

### 3.2 Frontend

- SPA Vue 3 servie en production par le process Fastify (build Vite statique)
- En développement : Vite dev server avec proxy `/api` vers Fastify
- État global : Pinia (comptes, enveloppes, mois courant)
- Pas de routeur complexe requis : vues principales = Tableau de bord, Transactions,
  Budget mensuel, Comptes, Rapports (v3)

## 4. Modèle de données

### 4.1 Principes

- **Montants en centimes** : colonne `amount_mins` INTEGER. 12,34 € → `1234`.
  Convention de signe : les dépenses sont stockées en **négatif**, les revenus en positif,
  les transferts comme paire (débit + crédit) ou via une transaction spéciale de type `transfer`.
- **Types de transaction** : `expense` (négatif), `income` (positif), `transfer` (entre deux comptes).
- **Le budget est mensuel** : pour chaque mois civil, on alloue le revenu aux enveloppes.
  Le solde disponible d'une enveloppe = somme des allocations du mois − somme des dépenses du mois.
- **Comptes** : solde calculé = solde initial + somme des transactions du compte.
  Pas de comptes de crédit dédiés, mais **un compte peut avoir un solde négatif**
  (hypothèque, prêt, découvert) — c'est simplement un solde qui descend sous 0.

### 4.2 Schéma SQLite (v1)

```sql
CREATE TABLE category_groups (
  id          TEXT PRIMARY KEY,          -- UUID
  name        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  deleted_at  TEXT                        -- soft delete (ISO 8601)
);

CREATE TABLE categories (
  id          TEXT PRIMARY KEY,          -- UUID
  group_id    TEXT NOT NULL REFERENCES category_groups(id),
  name        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  deleted_at  TEXT
);

CREATE TABLE accounts (
  id              TEXT PRIMARY KEY,      -- UUID
  name            TEXT NOT NULL,
  opening_balance_mins INTEGER NOT NULL DEFAULT 0,  -- centimes, peut être négatif
  position        INTEGER NOT NULL,
  closed_at       TEXT                    -- soft delete (compte clôturé)
);

CREATE TABLE transactions (
  id           TEXT PRIMARY KEY,         -- UUID
  account_id   TEXT NOT NULL REFERENCES accounts(id),
  category_id  TEXT REFERENCES categories(id),  -- NULL pour les transferts
  transfer_account_id TEXT REFERENCES accounts(id), -- NULL sauf pour type 'transfer'
  date         TEXT NOT NULL,             -- ISO 8601 (YYYY-MM-DD)
  amount_mins  INTEGER NOT NULL,          -- centimes, signé
  type         TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  note         TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE INDEX idx_transactions_date ON transactions(date);
CREATE INDEX idx_transactions_account ON transactions(account_id);
CREATE INDEX idx_transactions_category ON transactions(category_id);

-- Budget alloué par enveloppe et par mois civil
CREATE TABLE budget_allocations (
  id              TEXT PRIMARY KEY,      -- UUID
  category_id     TEXT NOT NULL REFERENCES categories(id),
  month           TEXT NOT NULL,          -- 'YYYY-MM' (mois civil)
  allocated_mins  INTEGER NOT NULL,       -- centimes alloués (peut être négatif après ajustements)
  UNIQUE(category_id, month)
);
```

### 4.3 v2 (ajouts au schéma)

```sql
CREATE TABLE recurring_rules (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES accounts(id),
  category_id     TEXT REFERENCES categories(id),
  transfer_account_id TEXT REFERENCES accounts(id),
  type            TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  amount_mins     INTEGER NOT NULL,
  note            TEXT,
  schedule        TEXT NOT NULL,          -- JSON : fréquence + jour(s) + fin éventuelle
  last_generated  TEXT,                    -- ISO 8601 du dernier mois généré
  created_at      TEXT NOT NULL
);

CREATE TABLE imported_transactions (   -- suivi des imports CSV pour déduplication
  id             TEXT PRIMARY KEY,
  batch_id       TEXT NOT NULL,
  fingerprint    TEXT NOT NULL,          -- hash(date, account, amount, note)
  transaction_id TEXT REFERENCES transactions(id),
  UNIQUE(batch_id, fingerprint)
);
```

### 4.4 v3 — YNAB4 (drapeaux on_budget / cleared, import CSV)

- `accounts.on_budget` (0/1) : compte dans le budget ou hors budget ; seule une dépense sur
  un compte on-budget exige une enveloppe (les comptes hors budget ne sont pas contraints).
- `transactions.cleared` (0/1) : transaction réglée (provenant d'un import) ou non (saisie
  manuelle = non réglée par défaut).
- Clôture d'un compte = `closed_at` (soft delete), pas de drapeau supplémentaire.
- Table `imported_transactions (batch_id, fingerprint)` : déduplication inter-imports par
  empreinte sha256 de `date|accountId|amount|note`.
- Le classement des comptes à l'import (on-budget / hors-budget / clôturés) est piloté par
  les listes `.env` (YNAB4_ON_BUDGET_ACCOUNTS, YNAB4_OFF_BUDGET_ACCOUNTS, YNAB4_CLOSED_ACCOUNTS).

## 5. Cas d'usage métier (v1)

| # | Cas d'usage | Règles métier |
|---|---|---|
| UC-01 | Créer/renommer/clôturer un compte | Solde initial en centimes ; clôture = soft delete |
| UC-02 | Créer/renommer/supprimer un groupe d'enveloppes | Suppression en cascade des enveloppes (soft) |
| UC-03 | Créer/renommer/supprimer une enveloppe | Dans un groupe ; suppression soft |
| UC-04 | Enregistrer une dépense | Débite le compte, crédite l'allocation de l'enveloppe du mois |
| UC-05 | Enregistrer un revenu | Crédite le compte ; **augmente le "Ready to Assign"** du mois courant |
| UC-06 | Enregistrer un transfert | Débite un compte, crédite l'autre ; pas d'enveloppe |
| UC-07 | Allouer le budget du mois | Répartir le "Ready to Assign" entre les enveloppes du mois |
| UC-08 | Déplacer de l'argent entre enveloppes | "Roll with the punches" ; ajuste les allocations du mois |
| UC-09 | Voir le budget du mois | Par enveloppe : alloué / dépensé / restant ; total Ready to Assign |
| UC-10 | Voir le solde de chaque compte | Solde initial + somme des transactions |
| UC-11 | Lister/filtrer les transactions | Par compte, enveloppe, période, type, texte libre |
| UC-12 | Supprimer une transaction | Soft delete (auditabilité) ; répercute sur le budget du mois |

**Règle d'or** : le "Ready to Assign" du mois = total des revenus du mois − total alloué aux enveloppes.
Il peut être négatif (on a alloué plus que reçu) — l'application **alerte** mais ne bloque pas.

## 6. API HTTP (v1)

Préfixe `/api`. Formats JSON. Montants toujours en centimes (`*_mins`). Dates ISO 8601.

| Méthode | Route | Cas d'usage |
|---|---|---|
| GET | `/api/accounts` | UC-10 |
| POST | `/api/accounts` | UC-01 |
| PATCH | `/api/accounts/:id` | UC-01 |
| DELETE | `/api/accounts/:id` | UC-01 (clôture soft) |
| GET | `/api/groups` | UC-02 |
| POST | `/api/groups` | UC-02 |
| PATCH | `/api/groups/:id` | UC-02 |
| DELETE | `/api/groups/:id` | UC-02 |
| GET | `/api/categories` | UC-03 (avec `?group_id=`) |
| POST | `/api/categories` | UC-03 |
| PATCH | `/api/categories/:id` | UC-03 |
| DELETE | `/api/categories/:id` | UC-03 |
| GET | `/api/transactions?account_id=&category_id=&from=&to=&type=&q=` | UC-11 |
| POST | `/api/transactions` | UC-04/05/06 |
| PATCH | `/api/transactions/:id` | UC-04/05/06 |
| DELETE | `/api/transactions/:id` | UC-12 |
| GET | `/api/budget/:month` (mois = `YYYY-MM`) | UC-09 |
| PUT | `/api/budget/:month/allocations` | UC-07/08 (allocation globale du mois) |
| GET | `/api/ready-to-assign/:month` | UC-09 |

**Conventions d'erreur** : JSON `{"error": {"code": "...", "message": "..."}}` ;
codes HTTP 400 (validation), 404 (inconnu), 409 (conflit métier), 422 (règle métier violée).

## 7. Périmètre par version

### v1 — Cœur YNAB (MVP) — *specifiée ci-dessus*
- [x] UC-01 → UC-12 (§5), API (§6), schéma (§4.2)
- [ ] Frontend : Tableau de bord (mois courant, Ready to Assign, soldes comptes)
- [ ] Frontend : saisie de transaction rapide (dépense/revenu/transfert)
- [ ] Frontend : vue budget mensuelle par groupe d'enveloppes
- [ ] Frontend : gestion comptes/enveloppes (CRUD)
- [ ] Frontend : liste/filter de transactions
- [ ] Rapport simple : dépenses par enveloppe sur une période

### v2 — Confort
- [ ] Import CSV avec mapping des colonnes + déduplication (`imported_transactions`)
- [ ] Transactions récurrentes (`recurring_rules`) avec génération au changement de mois
- [ ] Rattachement/enrichissement en un clic des transactions importées
- [ ] Rapport : tendance de dépenses par catégorie (mois vs mois)

### v3 — Visualisation et objectifs
- [ ] Objectifs/cibles par enveloppe (économie mensuelle, objectif par date)
- [ ] Graphiques (patrimoine net, dépenses par enveloppe)
- [ ] Simulateur de remboursement de prêt (intérêts vs capital)
- [ ] "Sandbox" de scénarios budgétaires

## 8. Hors périmètre

- Multi-utilisateurs / partage de budget
- Import bancaire direct (connexion API banque)
- Multi-devises
- Mobile natif (responsive web suffit)
- Authentification / chiffrement (données locales, machine unique)
- Comptes de crédit dédiés (pas de gestion de carte de crédit ; un solde négatif
  sur un compte courant/hypothèque/prêt est simplement autorisé)

## 9. Journal des décisions

| Date | Décision |
|---|---|
| 2026-12-13 | v0.1 — création du document, choix Vue 3 + SQLite, local-only, EUR, UI français |
| 2026-12-13 | v0.2 — backend Node + Fastify en architecture hexagonale ; période budgétaire = mois civil ; pas de comptes de crédit (soldes négatifs autorisés sur tout compte) ; nom : **Personal Budget** ; pas de git init pour l'instant ; implémentation déléguée à une software factory |
| 2026-12-13 | v1.0 — validation finale : convention de signe confirmée (dépenses négatives, revenus positifs, transferts = type dédié) ; "Ready to Assign" peut être négatif (alerte sans blocage) ; spécifications figées pour l'implémentation v1 |
| 2026-12-19 | v3 — YNAB4 : drapeaux on_budget/cleared (migration v3) + imported_transactions (v4) ; import du registre CSV avec classement par `.env` ; chrome YNAB4 (sidebar, registre /compte/:id, barre de mois) |