/**
 * Import du registre YNAB4 (U2) : comptes (on/off-budget + closed depuis l'environnement),
 * groupes, enveloppes, transactions.
 *
 * Décisions de mappage (handoff §6 + règles utilisateur) :
 *  - une ligne « Starting Balance » devient une transaction ordinaire (pas de solde d'ouverture) ;
 *  - les lignes à montant nul sont ignorées (aucun effet sur un solde) ;
 *  - les transferts sont fusionnés par paire miroir (date+montant+comptes) en un seul mouvement ;
 *  - on_budget / closed_at viennent de l'environnement (.env), pas d'une heuristique ;
 *  - déduplication inter-imports par empreinte (date, compte, montant, note) via imported_transactions.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Account, Transaction } from '../../domain/entities.js';
import type { AccountRepository, CategoryRepository, ImportRepository, TransactionRepository } from '../ports/out.js';
import type { ImportSummary, TransactionUseCases, Ynab4ImportUseCases } from '../ports/in.js';
import { parseRegister, type RegisterRow } from './ynab4-register-parser.js';
import { closedAccounts, onBudgetAccounts } from './account-classification.js';

const TRANSFER_PREFIX = 'Transfer : ';

function fingerprint(date: string, accountId: string, amountMins: number, note: string | null): string {
  return createHash('sha256').update(`${date}|${accountId}|${amountMins}|${note ?? ''}`).digest('hex');
}

export class Ynab4ImportServiceImpl implements Ynab4ImportUseCases {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly categories: CategoryRepository,
    private readonly imports: ImportRepository,
    private readonly txUseCases: TransactionUseCases,
  ) {}

  importRegister(text: string): ImportSummary {
    const rows = parseRegister(text);
    const batchId = randomUUID();
    const onBudget = onBudgetAccounts();
    const closed = closedAccounts();
    const now = new Date().toISOString();

    const summary: ImportSummary = {
      accountsCreated: 0,
      groupsCreated: 0,
      categoriesCreated: 0,
      transactionsCreated: 0,
      transactionsSkippedDuplicate: 0,
      rowsSkippedZeroAmount: 0,
    };

    // --- comptes : un par nom (y compris les comptes clôturés), drapeaux depuis l'env ---
    const accountIdByName = new Map<string, string>();
    for (const a of this.accounts.list({ includeClosed: true })) {
      if (!accountIdByName.has(a.name)) accountIdByName.set(a.name, a.id);
    }
    let position = this.accounts.list({ includeClosed: true }).length;
    for (const row of rows) {
      const name = row.accountName;
      if (name === '' || accountIdByName.has(name)) continue;
      const account: Account = {
        id: randomUUID(),
        name,
        openingBalanceMins: 0, // le solde d'ouverture vit dans les transactions ( Starting Balance )
        position: position++,
        onBudget: onBudget.has(name),
        closedAt: closed.has(name) ? now : null,
      };
      this.accounts.insert(account);
      accountIdByName.set(name, account.id);
      summary.accountsCreated++;
    }
    // Les comptes nommés par un transfert mais absents du registre sont créés hors budget.
    const ensureAccount = (name: string): string => {
      const existing = accountIdByName.get(name);
      if (existing) return existing;
      const account: Account = {
        id: randomUUID(), name, openingBalanceMins: 0, position: position++,
        onBudget: false, closedAt: null,
      };
      this.accounts.insert(account);
      accountIdByName.set(name, account.id);
      summary.accountsCreated++;
      return account.id;
    };

    // --- groupes (Master Category) puis enveloppes (Category), dédupliqués par nom ---
    const groupIdByName = new Map<string, string>();
    for (const g of this.categories.listGroups({ includeDeleted: false })) {
      if (!groupIdByName.has(g.name)) groupIdByName.set(g.name, g.id);
    }
    const ensureGroup = (name: string): string => {
      const existing = groupIdByName.get(name);
      if (existing) return existing;
      const group = { id: randomUUID(), name, position: groupIdByName.size, deletedAt: null };
      this.categories.insertGroup(group);
      groupIdByName.set(name, group.id);
      summary.groupsCreated++;
      return group.id;
    };
    const categoryIdByKey = new Map<string, string>();
    for (const c of this.categories.listCategories({ includeDeleted: false })) {
      categoryIdByKey.set(`${c.groupId}|${c.name}`, c.id);
    }
    const ensureCategory = (groupId: string, name: string): string => {
      const key = `${groupId}|${name}`;
      const existing = categoryIdByKey.get(key);
      if (existing) return existing;
      const category = { id: randomUUID(), groupId, name, position: 0, deletedAt: null };
      this.categories.insertCategory(category);
      categoryIdByKey.set(key, category.id);
      summary.categoriesCreated++;
      return category.id;
    };

    // --- transferts : fusion des paires miroir (date+montant+comptes) en un mouvement ---
    const seenTransfer = new Set<string>();
    // --- transactions ---
    for (const row of rows) {
      const magnitude = row.outflowMins > 0 ? row.outflowMins : row.inflowMins;
      if (magnitude <= 0) {
        summary.rowsSkippedZeroAmount++;
        continue;
      }
      const accountId = accountIdByName.get(row.accountName);
      if (accountId === undefined) continue; // compte inconnu : ne devrait pas arriver

      let type: Transaction['type'];
      let sourceId = accountId;
      let transferAccountId: string | null = null;
      if (row.payee.startsWith(TRANSFER_PREFIX)) {
        const otherName = row.payee.slice(TRANSFER_PREFIX.length).trim();
        const otherId = ensureAccount(otherName);
        type = 'transfer';
        if (row.outflowMins > 0) {
          sourceId = accountId; // le compte du registre envoie
          transferAccountId = otherId;
        } else {
          sourceId = otherId; // le compte du registre reçoit : la source est l'autre
          transferAccountId = accountId;
        }
        const mirrorKey = `${row.date}|${magnitude}|${[row.accountName, otherName].sort().join('|')}`;
        if (seenTransfer.has(mirrorKey)) {
          summary.transactionsSkippedDuplicate++;
          continue;
        }
        seenTransfer.add(mirrorKey);
      } else {
        type = row.outflowMins > 0 ? 'expense' : 'income';
      }

      const fp = fingerprint(row.date, sourceId, magnitude, row.memo === '' ? null : row.memo);
      if (this.imports.existsFingerprint(fp)) {
        summary.transactionsSkippedDuplicate++;
        continue;
      }

      const categoryId =
        type === 'expense' && row.category !== ''
          ? ensureCategory(ensureGroup(row.masterCategory === '' ? 'Sans groupe' : row.masterCategory), row.category)
          : null;

      const t = this.txUseCases.createTransaction({
        accountId: sourceId,
        categoryId,
        transferAccountId,
        date: row.date,
        amountMins: magnitude,
        type,
        note: row.memo === '' ? null : row.memo,
        payee: row.payee === '' ? null : row.payee,
        cleared: row.cleared,
      });
      this.imports.record({ batchId, fingerprint: fp, transactionId: t.id });
      summary.transactionsCreated++;
    }

    return summary;
  }
}
