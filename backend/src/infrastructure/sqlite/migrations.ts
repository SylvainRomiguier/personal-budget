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

/**
 * v3 : drapeaux YNAB4 — comptes on/off budget + transactions réglées (handoff §6).
 * cleared défaut 0 : une transaction créée à la main est non réglée par défaut ;
 * seules l'import d'un fichier de rapprochement ou une action explicite la règlent.
 */
export const MIGRATIONS_003_YNAB4_FLAGS = `
ALTER TABLE accounts ADD COLUMN on_budget INTEGER NOT NULL DEFAULT 1;
ALTER TABLE transactions ADD COLUMN cleared INTEGER NOT NULL DEFAULT 0;
`;

/**
 * v4 : suivi des imports CSV (déduplication par empreinte, spécifications §4.3).
 * Une ligne par transaction importée ; l'empreinte évite les doublats entre imports.
 */
export const MIGRATIONS_004_IMPORTED_TRANSACTIONS = `
CREATE TABLE imported_transactions (
  id             TEXT PRIMARY KEY,
  batch_id       TEXT NOT NULL,
  fingerprint    TEXT NOT NULL,
  transaction_id TEXT REFERENCES transactions(id),
  UNIQUE(batch_id, fingerprint)
);

CREATE INDEX idx_imported_fingerprint ON imported_transactions(fingerprint);
`;

/**
 * v5 : C1 — la dédup par empreinte ne joue plus qu'ENTRE imports ; à l'intérieur d'un lot,
 * le registre fait foi (deux lignes légitimes peuvent porter la même empreinte). Le
 * contrainte UNIQUE(batch_id, fingerprint) de v4 est donc retirée (table reconstruite).
 */
export const MIGRATIONS_005_IMPORTED_DEDUP_SCOPE = `
CREATE TABLE imported_transactions_v5 (
  id             TEXT PRIMARY KEY,
  batch_id       TEXT NOT NULL,
  fingerprint    TEXT NOT NULL,
  transaction_id TEXT REFERENCES transactions(id)
);

INSERT INTO imported_transactions_v5 (id, batch_id, fingerprint, transaction_id)
  SELECT id, batch_id, fingerprint, transaction_id FROM imported_transactions;

DROP TABLE imported_transactions;

ALTER TABLE imported_transactions_v5 RENAME TO imported_transactions;

CREATE INDEX idx_imported_fingerprint ON imported_transactions(fingerprint);
`;

/**
 * v6 : snapshot de la colonne « Category Balance » de l'export Budget YNAB4.
 * Décision utilisateur : la colonne SOLDE de l'app affiche exactement la valeur
 * importée pour les mois couverts par l'export (YNAB4 contient des artefacts
 * historiques — resets de solde 2016-2019 — non dérivables des transactions).
 * Les mois hors export retombent sur la chaîne carry-over calculée.
 */
export const MIGRATIONS_006_CATEGORY_BALANCES = `
CREATE TABLE category_balances (
  id           TEXT PRIMARY KEY,
  category_id  TEXT NOT NULL REFERENCES categories(id),
  month        TEXT NOT NULL,
  balance_mins INTEGER NOT NULL,
  UNIQUE(category_id, month)
);
`;

/**
 * v7 : import d'un relevé bancaire LCL + réconciliation (SPEC.md « Import relevé bancaire »).
 *  - accounts.bank_id : référence du compte côté banque (ex. « 03000 911557J »), optionnelle ;
 *    sert à valider (avertissement doux) qu'un fichier importé appartient bien au compte.
 *  - transactions.source : origine de la ligne — 'manual' (saisie utilisateur, défaut) ou 'bank'
 *    (créée par l'import d'un relevé). Pilote le badge « à catégoriser », la règle
 *    « enveloppe ⇒ réglée » et l'éligibilité à la fusion manuelle.
 */
export const MIGRATIONS_007_BANK_RECONCILIATION = `
ALTER TABLE accounts ADD COLUMN bank_id TEXT;
ALTER TABLE transactions ADD COLUMN source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','bank'));
`;

/**
 * v8 : éclats de transaction (« Split (multiple categories)… », SPEC.md v2.0).
 * Une transaction parente conserve son identité de registre (compte, date, type, montant
 * signé total) ; chaque sous-ligne porte (compte de transfert OU bénéficiaire) + enveloppe
 * + montant signé. Σ sous-lignes == parent (règle R1, bloquante côté use case).
 */
export const MIGRATIONS_008_TRANSACTION_SPLITS = `
CREATE TABLE transaction_splits (
  id                  TEXT PRIMARY KEY,
  transaction_id      TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  position            INTEGER NOT NULL,
  category_id         TEXT REFERENCES categories(id),
  transfer_account_id TEXT REFERENCES accounts(id),
  payee               TEXT,
  amount_mins         INTEGER NOT NULL
);

CREATE INDEX idx_splits_transaction ON transaction_splits(transaction_id);
`;

/**
 * v9 : réconciliation d'un compte (SPEC.md v3.0).
 *  - transactions.reconciled : drapeau « cadenas » persisté (indicatif uniquement, ne bloque rien) ;
 *  - source CHECK étendu à 'reconciliation' (transaction d'ajustement créée par la réconciliation).
 * SQLite ne permet pas de modifier une contrainte CHECK : la table transactions est donc
 * reconstruite (même pattern que v5 pour imported_transactions). Les tables enfants qui
 * référencent transactions (imported_transactions, transaction_splits) sont détachées puis
 * recréées pour préserver leurs données : on crée d'abord les copies _v9 (référençant
 * transactions_v9), on supprime les originaux, on renomme transactions_v9 → transactions (le
 * RENAME remappe alors les FK des copies), puis on renomme les copies _v9 sous leurs noms
 * définitifs.
 */
export const MIGRATIONS_009_ACCOUNT_RECONCILIATION = `
CREATE TABLE transactions_v9 (
  id                  TEXT PRIMARY KEY,
  account_id          TEXT NOT NULL REFERENCES accounts(id),
  category_id         TEXT REFERENCES categories(id),
  transfer_account_id TEXT REFERENCES accounts(id),
  date                TEXT NOT NULL,
  amount_mins         INTEGER NOT NULL,
  type                TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
  note                TEXT,
  payee               TEXT,
  source              TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','bank','reconciliation')),
  cleared             INTEGER NOT NULL DEFAULT 0,
  reconciled          INTEGER NOT NULL DEFAULT 0,
  deleted_at          TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

INSERT INTO transactions_v9 (id, account_id, category_id, transfer_account_id, date, amount_mins, type, note, payee, source, cleared, deleted_at, created_at, updated_at)
  SELECT id, account_id, category_id, transfer_account_id, date, amount_mins, type, note, payee, source, cleared, deleted_at, created_at, updated_at
  FROM transactions;

CREATE TABLE imported_transactions_v9 (
  id             TEXT PRIMARY KEY,
  batch_id       TEXT NOT NULL,
  fingerprint    TEXT NOT NULL,
  transaction_id TEXT REFERENCES transactions_v9(id)
);
INSERT INTO imported_transactions_v9 (id, batch_id, fingerprint, transaction_id)
  SELECT id, batch_id, fingerprint, transaction_id FROM imported_transactions;
DROP TABLE imported_transactions;

CREATE TABLE transaction_splits_v9 (
  id                  TEXT PRIMARY KEY,
  transaction_id      TEXT NOT NULL REFERENCES transactions_v9(id) ON DELETE CASCADE,
  position            INTEGER NOT NULL,
  category_id         TEXT REFERENCES categories(id),
  transfer_account_id TEXT REFERENCES accounts(id),
  payee               TEXT,
  amount_mins         INTEGER NOT NULL
);
INSERT INTO transaction_splits_v9 (id, transaction_id, position, category_id, transfer_account_id, payee, amount_mins)
  SELECT id, transaction_id, position, category_id, transfer_account_id, payee, amount_mins FROM transaction_splits;
DROP TABLE transaction_splits;

DROP TABLE transactions;

ALTER TABLE transactions_v9 RENAME TO transactions;
ALTER TABLE imported_transactions_v9 RENAME TO imported_transactions;
ALTER TABLE transaction_splits_v9 RENAME TO transaction_splits;

CREATE INDEX idx_transactions_date ON transactions(date);
CREATE INDEX idx_transactions_account ON transactions(account_id);
CREATE INDEX idx_transactions_category ON transactions(category_id);
CREATE INDEX idx_splits_transaction ON transaction_splits(transaction_id);
`;

export const MIGRATIONS: ReadonlyArray<string> = [MIGRATIONS_001_INITIAL, MIGRATIONS_002_PAYEE, MIGRATIONS_003_YNAB4_FLAGS, MIGRATIONS_004_IMPORTED_TRANSACTIONS, MIGRATIONS_005_IMPORTED_DEDUP_SCOPE, MIGRATIONS_006_CATEGORY_BALANCES, MIGRATIONS_007_BANK_RECONCILIATION, MIGRATIONS_008_TRANSACTION_SPLITS, MIGRATIONS_009_ACCOUNT_RECONCILIATION];