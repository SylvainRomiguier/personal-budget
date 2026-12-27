/**
 * Routes HTTP — adaptateur pilote (driving).
 * Routes minces : validation Zod → cas d'usage → réponse JSON (spécifications §3.1).
 * 18 routes v1 (tableau §7 des spécifications).
 */
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import { InvalidInputError } from '../../domain/errors.js';
import { MonthPeriod } from '../../domain/value-objects/month-period.js';
import type {
  Account,
  Category,
  CategoryGroup,
  SplitLine,
  Transaction,
} from '../../domain/entities.js';
import type {
  AccountUseCases,
  BankImportUseCases,
  BudgetUseCases,
  CategoryUseCases,
  GroupUseCases,
  ReportUseCases,
  TransactionUseCases,
  Ynab4ImportUseCases,
} from '../../application/ports/in.js';
import type { TransactionFilter } from '../../application/ports/out.js';
import type { SplitLineInput } from '../../application/ports/in.js';
import {
  allocationsSchema,
  createAccountSchema,
  createCategorySchema,
  createGroupSchema,
  createTransactionSchema,
  importBankLclSchema,
  mergeTransactionsSchema,
  patchAccountSchema,
  patchNameSchema,
  patchTransactionSchema,
  parseBody,
  reconcileSchema,
  splitLineSchema,
} from '../validation/schemas.js';

export interface UseCases {
  accounts: AccountUseCases;
  groups: GroupUseCases;
  categories: CategoryUseCases;
  transactions: TransactionUseCases;
  imports: Ynab4ImportUseCases;
  bankImports: BankImportUseCases;
  budget: BudgetUseCases;
  reports: ReportUseCases;
}

// --- sérialisation JSON (snake_case, montants *_mins) ---

function accountJson(a: Account) {
  return {
    id: a.id,
    name: a.name,
    opening_balance_mins: a.openingBalanceMins,
    position: a.position,
    on_budget: a.onBudget,
    bank_id: a.bankId,
    closed_at: a.closedAt,
  };
}

function groupJson(g: CategoryGroup) {
  return { id: g.id, name: g.name, position: g.position, deleted_at: g.deletedAt };
}

function categoryJson(c: Category) {
  return { id: c.id, group_id: c.groupId, name: c.name, position: c.position, deleted_at: c.deletedAt };
}

function splitLineInput(s: z.infer<typeof splitLineSchema>): SplitLineInput {
  return {
    categoryId: s.category_id ?? null,
    transferAccountId: s.transfer_account_id ?? null,
    payee: s.payee ?? null,
    amountMins: s.amount_mins,
  };
}

function splitJson(s: SplitLine) {
  return {
    id: s.id,
    transaction_id: s.transactionId,
    position: s.position,
    category_id: s.categoryId,
    transfer_account_id: s.transferAccountId,
    payee: s.payee,
    amount_mins: s.amountMins,
  };
}

function transactionJson(t: Transaction) {
  return {
    id: t.id,
    account_id: t.accountId,
    category_id: t.categoryId,
    transfer_account_id: t.transferAccountId,
    date: t.date,
    amount_mins: t.amountMins,
    type: t.type,
    note: t.note,
    payee: t.payee,
    source: t.source,
    cleared: t.cleared,
    reconciled: t.reconciled,
    created_at: t.createdAt,
    updated_at: t.updatedAt,
    // Sous-lignes d'éclat (« Split (multiple categories)… ») : absent si la
    // transaction n'est pas éclatée.
    ...(t.splits && t.splits.length > 0 ? { splits: t.splits.map(splitJson) } : {}),
  };
}

// --- helpers de query ---

function boolParam(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  const s = String(value);
  if (s === 'true' || s === '1') return true;
  if (s === 'false' || s === '0') return false;
  throw new InvalidInputError(`Paramètre booléen invalide : ${s}`);
}

function strParam(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return String(value);
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function dateParam(value: unknown, name: string): string | undefined {
  const s = strParam(value);
  if (s === undefined) return undefined;
  if (!ISO_DATE_RE.test(s)) throw new InvalidInputError(`Paramètre « ${name} » invalide : ${s} (YYYY-MM-DD attendu)`);
  return s;
}

function typeParam(value: unknown): 'expense' | 'income' | 'transfer' | undefined {
  const s = strParam(value);
  if (s === undefined) return undefined;
  if (s !== 'expense' && s !== 'income' && s !== 'transfer') {
    throw new InvalidInputError(`Paramètre « type » invalide : ${s}`);
  }
  return s;
}

function monthParam(params: { month?: string }): string {
  const raw = params.month;
  if (raw === undefined) throw new InvalidInputError('Mois requis (YYYY-MM)');
  MonthPeriod.parse(raw); // lève InvalidMonthError (→ 400) si invalide
  return raw;
}

export function registerApiRoutes(app: FastifyInstance, useCases: UseCases): void {

  // --- import YNAB4 (U2) : registre CSV tabulé ; le corps peut dépasser 1 Mo ---

  app.post('/api/import/ynab4/register', { bodyLimit: 64 * 1024 * 1024 }, async (request) => {
    const body = request.body as { text?: unknown } | null;
    const text = typeof body?.text === 'string' ? body.text : undefined;
    if (text === undefined || text.trim() === '') {
      throw new InvalidInputError('Champ « text » requis (contenu du registre YNAB4)');
    }
    return useCases.imports.importRegister(text);
  });

  // --- import YNAB4 Budget (C2) : tous les mois → budget_allocations + category_balances ---

  app.post('/api/import/ynab4/budget', { bodyLimit: 64 * 1024 * 1024 }, async (request) => {
    const body = request.body as { text?: unknown } | null;
    const text = typeof body?.text === 'string' ? body.text : undefined;
    if (text === undefined || text.trim() === '') {
      throw new InvalidInputError('Champ « text » requis (contenu du budget YNAB4)');
    }
    return useCases.imports.importBudget(text);
  });

  // --- import relevé bancaire LCL (SPEC §8) : corps { account_id, text } → rapport ---

  app.post('/api/import/bank-lcl', { bodyLimit: 64 * 1024 * 1024 }, async (request) => {
    const body = parseBody(importBankLclSchema, request.body);
    return useCases.bankImports.importBankLcl({ accountId: body.account_id, text: body.text });
  });

  // --- comptes (UC-01, UC-10) ---

  app.get('/api/accounts', async (request) => {
    const q = request.query as Record<string, unknown>;
    const accounts = useCases.accounts.listAccounts({ includeClosed: boolParam(q.include_closed) });
    return { accounts: accounts.map(accountJson) };
  });

  app.post('/api/accounts', async (request, reply) => {
    const body = parseBody(createAccountSchema, request.body);
    const account = useCases.accounts.createAccount({
      name: body.name,
      openingBalanceMins: body.opening_balance_mins,
      bankId: body.bank_id,
    });
    return reply.code(201).send({ account: accountJson(account) });
  });

  app.patch('/api/accounts/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = parseBody(patchAccountSchema, request.body);
    const account = useCases.accounts.updateAccount(id, {
      name: body.name,
      openingBalanceMins: body.opening_balance_mins,
      onBudget: body.on_budget,
      bankId: body.bank_id,
    });
    return { account: accountJson(account) };
  });

  app.delete('/api/accounts/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    useCases.accounts.closeAccount(id);
    return reply.code(204).send();
  });

  // --- réconciliation d'un compte (SPEC.md v3.0) : { date, balance_mins } → { adjustment, difference_mins } ---

  app.post('/api/accounts/:id/reconcile', async (request) => {
    const { id } = request.params as { id: string };
    const body = parseBody(reconcileSchema, request.body);
    const result = useCases.transactions.reconcileAccount(id, { date: body.date, balanceMins: body.balance_mins });
    return {
      adjustment: result.adjustment ? transactionJson(result.adjustment) : null,
      difference_mins: result.differenceMins,
    };
  });

  // --- groupes (UC-02) ---

  app.get('/api/groups', async (request) => {
    const q = request.query as Record<string, unknown>;
    return { groups: useCases.groups.listGroups({ includeDeleted: boolParam(q.include_deleted) }).map(groupJson) };
  });

  app.post('/api/groups', async (request, reply) => {
    const body = parseBody(createGroupSchema, request.body);
    return reply.code(201).send({ group: groupJson(useCases.groups.createGroup(body.name)) });
  });

  app.patch('/api/groups/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = parseBody(patchNameSchema, request.body);
    return { group: groupJson(useCases.groups.renameGroup(id, body.name)) };
  });

  app.delete('/api/groups/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    useCases.groups.deleteGroup(id);
    return reply.code(204).send();
  });

  // --- enveloppes (UC-03) ---

  app.get('/api/categories', async (request) => {
    const q = request.query as Record<string, unknown>;
    return {
      categories: useCases.categories
        .listCategories({ groupId: strParam(q.group_id), includeDeleted: boolParam(q.include_deleted) })
        .map(categoryJson),
    };
  });

  app.post('/api/categories', async (request, reply) => {
    const body = parseBody(createCategorySchema, request.body);
    return reply.code(201).send({ category: categoryJson(useCases.categories.createCategory({ groupId: body.group_id, name: body.name })) });
  });

  app.patch('/api/categories/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = parseBody(patchNameSchema, request.body);
    return { category: categoryJson(useCases.categories.renameCategory(id, body.name)) };
  });

  app.delete('/api/categories/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    useCases.categories.deleteCategory(id);
    return reply.code(204).send();
  });

  // --- transactions (UC-04..06, UC-11, UC-12) ---

  app.get('/api/transactions', async (request) => {
    const q = request.query as Record<string, unknown>;
    const filter: TransactionFilter = {
      accountId: strParam(q.account_id),
      categoryId: strParam(q.category_id),
      from: dateParam(q.from, 'from'),
      to: dateParam(q.to, 'to'),
      type: typeParam(q.type),
      q: strParam(q.q),
    };
    return { transactions: useCases.transactions.listTransactions(filter).map(transactionJson) };
  });

  app.post('/api/transactions', async (request, reply) => {
    const body = parseBody(createTransactionSchema, request.body);
    const t = useCases.transactions.createTransaction({
      accountId: body.account_id,
      categoryId: body.category_id ?? null,
      transferAccountId: body.transfer_account_id ?? null,
      date: body.date,
      amountMins: body.amount_mins,
      type: body.type,
      note: body.note ?? null,
      payee: body.payee ?? null,
      splits: body.splits?.map(splitLineInput),
    });
    return reply.code(201).send({ transaction: transactionJson(t) });
  });

  app.patch('/api/transactions/:id', async (request) => {
    const { id } = request.params as { id: string };
    const body = parseBody(patchTransactionSchema, request.body);
    const patch: Record<string, unknown> = {};
    if (body.account_id !== undefined) patch.accountId = body.account_id;
    if (body.category_id !== undefined) patch.categoryId = body.category_id;
    if (body.transfer_account_id !== undefined) patch.transferAccountId = body.transfer_account_id;
    if (body.date !== undefined) patch.date = body.date;
    if (body.amount_mins !== undefined) patch.amountMins = body.amount_mins;
    if (body.type !== undefined) patch.type = body.type;
    if (body.note !== undefined) patch.note = body.note;
    if (body.payee !== undefined) patch.payee = body.payee;
    if (body.cleared !== undefined) patch.cleared = body.cleared;
    if (body.splits !== undefined) patch.splits = body.splits.map(splitLineInput);
    return { transaction: transactionJson(useCases.transactions.updateTransaction(id, patch)) };
  });

  // Fusion manuelle (SPEC §6.7) : combine une transaction saisie (keep) et une ligne bancaire (merge).
  app.post('/api/transactions/merge', async (request) => {
    const body = parseBody(mergeTransactionsSchema, request.body);
    return { transaction: transactionJson(useCases.transactions.mergeTransactions(body.keep_id, body.merge_id)) };
  });

  app.delete('/api/transactions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    useCases.transactions.deleteTransaction(id);
    return reply.code(204).send();
  });

  // --- budget mensuel (UC-07..09) ---

  app.get('/api/budget/:month', async (request) => {
    const params = request.params as { month: string };
    const view = useCases.budget.monthBudget(monthParam(params));
    return {
      month: view.month,
      totals: {
        income_mins: view.totals.incomeMins,
        allocated_mins: view.totals.allocatedMins,
        ready_to_assign_mins: view.totals.readyToAssignMins,
      },
      income_this_mins: view.incomeThisMins,
      income_next_mins: view.incomeNextMins,
      uncategorized_count: view.uncategorizedCount,
      groups: view.groups.map((g) => ({
        group_id: g.groupId,
        name: g.name,
        categories: g.categories.map((c) => ({
          category_id: c.categoryId,
          name: c.name,
          allocated_mins: c.allocatedMins,
          spent_mins: c.spentMins,
          remaining_mins: c.remainingMins,
          balance_mins: c.balanceMins,
          deleted: c.deleted,
        })),
      })),
    };
  });

  app.put('/api/budget/:month/allocations', async (request) => {
    const params = request.params as { month: string };
    const body = parseBody(allocationsSchema, request.body);
    useCases.budget.setMonthAllocations(
      monthParam(params),
      body.allocations.map((a) => ({ categoryId: a.category_id, allocatedMins: a.allocated_mins })),
    );
    const view = useCases.budget.monthBudget(monthParam(params));
    return {
      month: view.month,
      totals: {
        income_mins: view.totals.incomeMins,
        allocated_mins: view.totals.allocatedMins,
        ready_to_assign_mins: view.totals.readyToAssignMins,
      },
      income_this_mins: view.incomeThisMins,
      income_next_mins: view.incomeNextMins,
      uncategorized_count: view.uncategorizedCount,
      groups: view.groups.map((g) => ({
        group_id: g.groupId,
        name: g.name,
        categories: g.categories.map((c) => ({
          category_id: c.categoryId,
          name: c.name,
          allocated_mins: c.allocatedMins,
          spent_mins: c.spentMins,
          remaining_mins: c.remainingMins,
          balance_mins: c.balanceMins,
          deleted: c.deleted,
        })),
      })),
    };
  });

  // --- rapport « Valeur nette » façon YNAB4 (SPEC.md §5) : série mensuelle ---

  app.get('/api/reports/net-worth', async (request) => {
    const q = request.query as Record<string, unknown>;
    const from = strParam(q.from);
    const to = strParam(q.to);
    const accounts =
      q.accounts === undefined || q.accounts === null || String(q.accounts) === ''
        ? undefined
        : String(q.accounts).split(',').filter((s) => s !== '');
    const view = useCases.reports.netWorth(from, to, accounts);
    return {
      months: view.months.map((m) => ({
        month: m.month,
        assets_mins: m.assetsMins,
        debts_mins: m.debtsMins,
        net_worth_mins: m.netWorthMins,
      })),
      totals: {
        assets_mins: view.totals.assetsMins,
        debts_mins: view.totals.debtsMins,
        net_worth_mins: view.totals.netWorthMins,
      },
    };
  });

  app.get('/api/ready-to-assign/:month', async (request) => {
    const params = request.params as { month: string };
    const r = useCases.budget.readyToAssign(monthParam(params));
    return {
      month: r.month,
      income_mins: r.incomeMins,
      allocated_mins: r.allocatedMins,
      ready_to_assign_mins: r.readyToAssignMins,
    };
  });
}