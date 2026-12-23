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
import type { AccountRepository, AllocationRepository, CategoryBalanceRepository, CategoryRepository, ImportRepository } from '../ports/out.js';
import type { ImportBudgetSummary, ImportSummary, TransactionUseCases, Ynab4ImportUseCases } from '../ports/in.js';
import { parseRegister, type RegisterRow } from './ynab4-register-parser.js';
import { parseBudget } from './ynab4-budget-parser.js';
import { closedAccounts, onBudgetAccounts } from './account-classification.js';

const TRANSFER_PREFIX = 'Transfer : ';

/**
 * Contrepartie d'un transfert YNAB4 : texte après la DERNIÈRE occurrence de
 * « Transfer : ». Le payeur peut être composé (« null / Transfer : X »,
 * « PRLV SEPA PREDICA / Transfer : X ») : startsWith ne suffit pas, sinon une
 * moitié de la paire miroir est classée expense/income et l'autre transfer → double comptage.
 */
export function transferCounterparty(payee: string): string | null {
  const i = payee.lastIndexOf(TRANSFER_PREFIX);
  if (i === -1) return null;
  return payee.slice(i + TRANSFER_PREFIX.length).trim();
}

/**
 * Empreinte d'une ligne de registre : date, compte source, montant SIGNÉ, contrepartie
 * (transferts), note. Le sens et la contrepartie distinguent des lignes légitimes qui
 * partagent date/compte/montant/note (ex. 5 transferts de 4 000 € le même jour).
 */
function fingerprint(date: string, accountId: string, signedMins: number, counterparty: string | null, note: string | null): string {
  return createHash('sha256')
    .update(`${date}|${accountId}|${signedMins}|${counterparty ?? ''}|${note ?? ''}`)
    .digest('hex');
}

export class Ynab4ImportServiceImpl implements Ynab4ImportUseCases {
  private groupIdByName = new Map<string, string>();
  private categoryIdByKey = new Map<string, string>();

  constructor(
    private readonly accounts: AccountRepository,
    private readonly categories: CategoryRepository,
    private readonly imports: ImportRepository,
    private readonly txUseCases: TransactionUseCases,
    private readonly allocations: AllocationRepository,
    private readonly categoryBalances: CategoryBalanceRepository,
  ) {}

  /** (Re)charge les tables de nommage groupe/enveloppe depuis la persistance. */
  private initNameMaps(): void {
    this.groupIdByName = new Map();
    this.categoryIdByKey = new Map();
    for (const g of this.categories.listGroups({ includeDeleted: false })) {
      if (!this.groupIdByName.has(g.name)) this.groupIdByName.set(g.name, g.id);
    }
    for (const c of this.categories.listCategories({ includeDeleted: false })) {
      const key = `${c.groupId}|${c.name}`;
      if (!this.categoryIdByKey.has(key)) this.categoryIdByKey.set(key, c.id);
    }
  }

  private ensureGroup(name: string, counters: { groupsCreated: number }): string {
    const existing = this.groupIdByName.get(name);
    if (existing) return existing;
    const group = { id: randomUUID(), name, position: this.groupIdByName.size, deletedAt: null };
    this.categories.insertGroup(group);
    this.groupIdByName.set(name, group.id);
    counters.groupsCreated++;
    return group.id;
  }

  private ensureCategory(groupId: string, name: string, counters: { categoriesCreated: number }): string {
    const key = `${groupId}|${name}`;
    const existing = this.categoryIdByKey.get(key);
    if (existing) return existing;
    const category = { id: randomUUID(), groupId, name, position: 0, deletedAt: null };
    this.categories.insertCategory(category);
    this.categoryIdByKey.set(key, category.id);
    counters.categoriesCreated++;
    return category.id;
  }

  importRegister(text: string): ImportSummary {
    const rows = parseRegister(text);
    const batchId = randomUUID();
    // Dédup uniquement ENTRE imports : snapshot des empreintes des lots précédents.
    // À l'intérieur d'un même import, le registre fait foi : aucune ligne non nulle n'est perdue.
    const priorFingerprints = new Set(this.imports.listFingerprints());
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
        bankId: null,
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
        onBudget: false, bankId: null, closedAt: null,
      };
      this.accounts.insert(account);
      accountIdByName.set(name, account.id);
      summary.accountsCreated++;
      return account.id;
    };

    // --- groupes (Master Category) puis enveloppes (Category), dédupliqués par nom ---
    this.initNameMaps();

    // --- transferts : appariement 1-1 des paires miroir en mouvements ---
    // YNAB4 peut dater différemment les deux côtés d'un même transfert, et un même
    // montant peut être transféré plusieurs fois entre deux comptes : les côtés sont
    // appariés par ordre (date puis ordre du fichier) au sein de chaque groupe
    // (montant, comptes, sens). Un côté orphelin reste un mouvement autonome.
    // Une paire miroir ne produit qu'un mouvement : on garde le côté qui porte
    // l'enveloppe (YNAB4 le compte en Outflows) ; à défaut, le plus tôt dans le fichier.
    const rowIdx = new Map<RegisterRow, number>();
    rows.forEach((r, i) => { rowIdx.set(r, i); });
    const pickKeeper = (a: RegisterRow, b: RegisterRow): RegisterRow => {
      const ca = a.category !== '';
      const cb = b.category !== '';
      if (ca !== cb) return ca ? a : b;
      return rowIdx.get(a)! <= rowIdx.get(b)! ? a : b;
    };
    const skippedRows = new Set<RegisterRow>();
    {
      const groups = new Map<string, { o: RegisterRow[]; i: RegisterRow[] }>();
      for (const row of rows) {
        const cp = transferCounterparty(row.payee);
        if (cp === null) continue;
        const mag = row.outflowMins > 0 ? row.outflowMins : row.inflowMins;
        if (mag <= 0) continue;
        const gk = `${mag}|${[row.accountName, cp].sort().join('|')}`;
        let g = groups.get(gk);
        if (!g) { g = { o: [], i: [] }; groups.set(gk, g); }
        (row.outflowMins > 0 ? g.o : g.i).push(row);
      }
      for (const [, g] of groups) {
        // 1. appariement par date : sorties ↔ entrées du même jour, par ordre.
        const byDate = new Map<string, { o: RegisterRow[]; i: RegisterRow[] }>();
        const bucketOf = (r: RegisterRow) => {
          let b = byDate.get(r.date);
          if (!b) { b = { o: [], i: [] }; byDate.set(r.date, b); }
          return b;
        };
        for (const r of g.o) bucketOf(r).o.push(r);
        for (const r of g.i) bucketOf(r).i.push(r);
        const leftoverO: RegisterRow[] = [];
        const leftoverI: RegisterRow[] = [];
        for (const [, b] of byDate) {
          const k = Math.min(b.o.length, b.i.length);
          for (let j = 0; j < k; j++) {
            const o = b.o[j]!;
            const i = b.i[j]!;
            skippedRows.add(pickKeeper(o, i) === o ? i : o);
          }
          for (let j = k; j < b.o.length; j++) leftoverO.push(b.o[j]!);
          for (let j = k; j < b.i.length; j++) leftoverI.push(b.i[j]!);
        }
        // 2. restants d'une date : YNAB4 peut dater différemment les deux côtés ;
        //    si autant de restants sortants qu'entrants, on les apparie par ordre.
        if (leftoverO.length === leftoverI.length) {
          for (let j = 0; j < leftoverO.length; j++) {
            const o = leftoverO[j]!;
            const i = leftoverI[j]!;
            skippedRows.add(pickKeeper(o, i) === o ? i : o);
          }
        }
      }
    }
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
      const counterparty = transferCounterparty(row.payee);
      if (counterparty === null) {
        type = row.outflowMins > 0 ? 'expense' : 'income';
      } else {
        const otherName = counterparty;
        const otherId = ensureAccount(otherName);
        type = 'transfer';
        if (row.outflowMins > 0) {
          sourceId = accountId; // le compte du registre envoie
          transferAccountId = otherId;
        } else {
          sourceId = otherId; // le compte du registre reçoit : la source est l'autre
          transferAccountId = accountId;
        }
        if (skippedRows.has(row)) {
          summary.transactionsSkippedDuplicate++;
          continue;
        }
      }

      const signedMins = type === 'income' ? magnitude : -magnitude;
      const fp = fingerprint(row.date, sourceId, signedMins, type === 'transfer' ? counterparty : null, row.memo === '' ? null : row.memo);
      if (priorFingerprints.has(fp)) {
        summary.transactionsSkippedDuplicate++;
        continue;
      }

      // YNAB4 conserve la Category sur TOUS les types (y compris les entrées
      // catégorisées, ex. remise fidélité) et les compte net dans Outflows.
      const categoryId =
        row.category === ''
          ? null
          : this.ensureCategory(this.ensureGroup(row.masterCategory === '' ? 'Sans groupe' : row.masterCategory, summary), row.category, summary);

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

  /**
   * C2 — import du fichier Budget YNAB4 : TOUS les mois alimentent
   * budget_allocations (remplacement intégral par mois, transactionnel FR-15).
   * La chaîne Solde doit démarrer au même mois que YNAB4 (2016-03) : sans
   * l'historique des mois anciens, la colonne Balance de la vue mensuelle ne
   * recalcule pas le carry-over YNAB (décision utilisateur : importer tout).
   */
  importBudget(text: string): ImportBudgetSummary {
    const rows = parseBudget(text);
    this.initNameMaps();
    const summary: ImportBudgetSummary = {
      monthsImported: 0,
      groupsCreated: 0,
      categoriesCreated: 0,
      allocationsWritten: 0,
    };
    const byMonth = new Map<string, Map<string, number>>();
    const byMonthBal = new Map<string, Map<string, number>>();
    for (const r of rows) {
      const groupId = this.ensureGroup(r.masterCategory === '' ? 'Sans groupe' : r.masterCategory, summary);
      const categoryId = this.ensureCategory(groupId, r.category, summary);
      let byCat = byMonth.get(r.month);
      if (!byCat) { byCat = new Map(); byMonth.set(r.month, byCat); }
      byCat.set(categoryId, (byCat.get(categoryId) ?? 0) + r.budgetedMins);
      let byBal = byMonthBal.get(r.month);
      if (!byBal) { byBal = new Map(); byMonthBal.set(r.month, byBal); }
      byBal.set(categoryId, (byBal.get(categoryId) ?? 0) + r.balanceMins);
    }
    for (const [month, byCat] of byMonth) {
      this.allocations.replaceForMonth(month, [...byCat].map(([categoryId, allocatedMins]) => ({ categoryId, allocatedMins })));
      summary.monthsImported++;
      summary.allocationsWritten += byCat.size;
      const byBal = byMonthBal.get(month);
      if (byBal) this.categoryBalances.replaceForMonth(month, [...byBal].map(([categoryId, balanceMins]) => ({ categoryId, balanceMins })));
    }
    return summary;
  }
}
