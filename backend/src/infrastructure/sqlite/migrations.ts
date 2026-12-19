/**
 * Migrations SQLite — v1 (spécifications §6).
 * Les tables v2 (recurring_rules, imported_transactions) ne sont PAS créées en v1.
 * Note A1 : transactions.deleted_at ajouté (UC-12 exige un soft delete).
 */
export const MIGRATIONS_001_INITIAL = `
CREATE TABLE category_groups (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  deleted_at  TEXT
);

CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  group_id    TEXT NOT NULL REFERENCES category_groups(id),
  name        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  deleted_at  TEXT
);

CREATE TABLE accounts (
  id                    TEXT PRIMARY KEY,
  name                  TEXT NOT NULL,
  opening_balance_mins  INTEGER NOT NULL DEFAULT 0,
  position              INTEGER NOT NULL,
  closed_at             TEXT
);

CREATE TABLE transactions (
  id                  TEXT PRIMARY KEY,
  account_id          TEXT NOT NULL REFERENCES accounts(id),
  category_id         TEXT REFERENCES categories(id),
  transfer_account_id TEXT REFERENCES accounts(id),
  date                TEXT NOT NULL,
  amount_mins         INTEGER NOT NULL,
  type                TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  note                TEXT,
  deleted_at          TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX idx_transactions_date ON transactions(date);
CREATE INDEX idx_transactions_account ON transactions(account_id);
CREATE INDEX idx_transactions_category ON transactions(category_id);

CREATE TABLE budget_allocations (
  id              TEXT PRIMARY KEY,
  category_id     TEXT NOT NULL REFERENCES categories(id),
  month           TEXT NOT NULL,
  allocated_mins  INTEGER NOT NULL,
  UNIQUE(category_id, month)
);
`;

/** v2 : transactions.payee (« Bénéficiaire », CR-2 FR-10). */
export const MIGRATIONS_002_PAYEE = `
ALTER TABLE transactions ADD COLUMN payee TEXT;
`;

/** v3 : drapeaux YNAB4 — comptes on/off budget + transactions réglées (handoff §6). */
export const MIGRATIONS_003_YNAB4_FLAGS = `
ALTER TABLE accounts ADD COLUMN on_budget INTEGER NOT NULL DEFAULT 1;
ALTER TABLE transactions ADD COLUMN cleared INTEGER NOT NULL DEFAULT 1;
`;

export const MIGRATIONS: ReadonlyArray<string> = [MIGRATIONS_001_INITIAL, MIGRATIONS_002_PAYEE, MIGRATIONS_003_YNAB4_FLAGS];