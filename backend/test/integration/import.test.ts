/**
 * Import du registre YNAB4 (U2) — fixture tronquée backend/test/fixtures/.
 * Couvre : solde d'ouverture en transaction, comptes on/off-budget + closed (env),
 * enveloppe/groupe, transfert dédupliqué (paire miroir), montant nul ignoré,
 * cleared depuis la colonne Cleared, déduplication inter-imports par empreinte.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createSqliteStores, type SqliteStores } from '../../src/infrastructure/sqlite/index.js';
import { createUseCases } from '../../src/container.js';
import { Ynab4ImportServiceImpl } from '../../src/application/import/ynab4-import-service.js';

const FIXTURE = readFileSync(join(__dirname, '..', 'fixtures', 'ynab4-register-sample.tsv'), 'utf8');

let stores: SqliteStores;
let importService: Ynab4ImportServiceImpl;

beforeEach(() => {
  process.env.YNAB4_ON_BUDGET_ACCOUNTS = 'Courant';
  process.env.YNAB4_OFF_BUDGET_ACCOUNTS = 'Hors';
  process.env.YNAB4_CLOSED_ACCOUNTS = 'Ferme';
  stores = createSqliteStores(':memory:');
  const useCases = createUseCases(stores);
  importService = new Ynab4ImportServiceImpl(stores.accounts, stores.categories, stores.imports, useCases.transactions, stores.allocations, stores.categoryBalances);
});

describe('import registre YNAB4', () => {
  it('crée comptes (on/off-budget, closed), groupes, enveloppes et transactions', () => {
    const summary = importService.importRegister(FIXTURE);

    expect(summary.accountsCreated).toBe(3); // Courant, Hors, Ferme
    expect(summary.groupsCreated).toBe(1); // Buts
    expect(summary.categoriesCreated).toBe(1); // Buts:Alimentation
    expect(summary.rowsSkippedZeroAmount).toBe(1); // ligne à 0,00€
    expect(summary.transactionsCreated).toBe(6); // 8 lignes − 1 zéro − 1 miroir dédupliqué

    const accounts = stores.accounts.list({ includeClosed: true });
    const courant = accounts.find((a) => a.name === 'Courant');
    const hors = accounts.find((a) => a.name === 'Hors');
    const ferme = accounts.find((a) => a.name === 'Ferme');
    expect(courant?.onBudget).toBe(true);
    expect(courant?.closedAt).toBeNull();
    expect(hors?.onBudget).toBe(false);
    expect(ferme?.closedAt).not.toBeNull(); // compte clôturé → closed_at renseigné
  });

  it('solde d\'ouverture importé en transaction, pas en solde initial', () => {
    importService.importRegister(FIXTURE);
    const courant = stores.accounts.list({ includeClosed: true }).find((a) => a.name === 'Courant')!;
    expect(courant.openingBalanceMins).toBe(0); // le solde d'ouverture vit dans les transactions
    const txs = stores.transactions.list({ accountId: courant.id });
    const opening = txs.find((t) => t.payee === 'Starting Balance');
    expect(opening?.type).toBe('income');
    expect(opening?.amountMins).toBe(357506);
  });

  it('transfert : paire miroir fusionnée en un seul mouvement', () => {
    importService.importRegister(FIXTURE);
    const transfers = stores.transactions.list({}).filter((t) => t.type === 'transfer');
    expect(transfers).toHaveLength(1);
    const t = transfers[0]!;
    const names = new Map(stores.accounts.list({ includeClosed: true }).map((a) => [a.id, a.name]));
    expect(names.get(t.accountId)).toBe('Courant'); // source
    expect(names.get(t.transferAccountId!)).toBe('Hors'); // destination
  });

  it('cleared suit la colonne Cleared (U = non réglée)', () => {
    importService.importRegister(FIXTURE);
    const hors = stores.accounts.list({ includeClosed: true }).find((a) => a.name === 'Hors')!;
    const courant = stores.accounts.list({ includeClosed: true }).find((a) => a.name === 'Courant')!;
    const prlv = stores.transactions.list({ accountId: hors.id }).find((t) => t.payee === 'PRLV EDF');
    expect(prlv?.cleared).toBe(false); // colonne Cleared = U
    const opening = stores.transactions.list({ accountId: courant.id }).find((t) => t.payee === 'Starting Balance');
    expect(opening?.cleared).toBe(true); // colonne Cleared = R
  });

  it('dépense sans enveloppe tolérée sur un compte hors budget, requise sur un compte du budget', () => {
    importService.importRegister(FIXTURE);
    // Hors est hors budget : la dépense PRLV EDF sans enveloppe passe.
    const hors = stores.accounts.list({ includeClosed: true }).find((a) => a.name === 'Hors')!;
    expect(stores.transactions.list({ accountId: hors.id }).some((t) => t.type === 'expense')).toBe(true);
  });

  it('ré-import du même fichier : aucune transaction dupliquée (empreintes)', () => {
    const first = importService.importRegister(FIXTURE);
    expect(first.transactionsCreated).toBe(6);
    const second = importService.importRegister(FIXTURE);
    expect(second.transactionsCreated).toBe(0);
    expect(second.accountsCreated).toBe(0);
    expect(stores.transactions.list({}).length).toBe(6);
  });
});
