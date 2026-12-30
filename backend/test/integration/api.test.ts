/**
 * Intégration API — les 18 routes v1 via app.inject (contrat §7 des spécifications).
 * Couvre FR-03..FR-18 et les conventions d'erreur (400/404/422).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createSqliteStores } from '../../src/infrastructure/sqlite/index.js';
import { createUseCases } from '../../src/container.js';
import { buildApp } from '../../src/presentation/http/app.js';

let app: FastifyInstance;

beforeEach(async () => {
  const stores = createSqliteStores(':memory:');
  app = buildApp(createUseCases(stores));
  await app.ready();
});

async function json(res: Awaited<ReturnType<FastifyInstance['inject']>>) {
  const text = res.body;
  return text ? JSON.parse(text) : null;
}

async function seedStructure() {
  const account = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Courant', opening_balance_mins: 10000 } });
  const accountId = (await json(account)).account.id;
  const group = await app.inject({ method: 'POST', url: '/api/groups', payload: { name: 'Vie courante' } });
  const groupId = (await json(group)).group.id;
  const category = await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: groupId, name: 'Courses' } });
  const categoryId = (await json(category)).category.id;
  return { accountId, groupId, categoryId };
}

describe('Comptes — UC-01/UC-10', () => {
  it('POST crée (201), GET liste, PATCH renomme/solde, DELETE clôture (204, idempotent)', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Courant', opening_balance_mins: 10000 } });
    expect(created.statusCode).toBe(201);
    const { account } = await json(created);
    expect(account).toMatchObject({ name: 'Courant', opening_balance_mins: 10000, position: 0, closed_at: null });

    const listed = await json(await app.inject({ method: 'GET', url: '/api/accounts' }));
    expect(listed.accounts).toHaveLength(1);

    const patched = await json(await app.inject({ method: 'PATCH', url: `/api/accounts/${account.id}`, payload: { name: 'Courant principal' } }));
    expect(patched.account.name).toBe('Courant principal');

    const patchedBalance = await json(await app.inject({ method: 'PATCH', url: `/api/accounts/${account.id}`, payload: { opening_balance_mins: -500 } }));
    expect(patchedBalance.account.opening_balance_mins).toBe(-500);

    expect((await app.inject({ method: 'DELETE', url: `/api/accounts/${account.id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'DELETE', url: `/api/accounts/${account.id}` })).statusCode).toBe(204); // idempotent
    expect((await json(await app.inject({ method: 'GET', url: '/api/accounts' }))).accounts).toHaveLength(0);
    expect((await json(await app.inject({ method: 'GET', url: '/api/accounts?include_closed=true' }))).accounts).toHaveLength(1);
  });

  it('400 sur nom vide ; 404 sur PATCH/DELETE inconnu', async () => {
    const bad = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: '   ' } });
    expect(bad.statusCode).toBe(400);
    const err = await json(bad);
    expect(err.error.code).toBe('validation');
    expect(err.error.message).toBeTruthy();

    expect((await app.inject({ method: 'PATCH', url: '/api/accounts/nope', payload: { name: 'x' } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'DELETE', url: '/api/accounts/nope' })).statusCode).toBe(404);
  });
});

describe('Groupes & enveloppes — UC-02/UC-03', () => {
  it('cascade soft delete du groupe ; 404 enveloppe dans groupe inconnu', async () => {
    const { groupId, categoryId } = await seedStructure();

    expect((await app.inject({ method: 'DELETE', url: `/api/groups/${groupId}` })).statusCode).toBe(204);
    expect((await json(await app.inject({ method: 'GET', url: '/api/categories' }))).categories).toHaveLength(0);
    expect((await json(await app.inject({ method: 'GET', url: '/api/categories?include_deleted=true' }))).categories.map((c: { id: string }) => c.id)).toContain(categoryId);

    const orphan = await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: 'inexistant', name: 'X' } });
    expect(orphan.statusCode).toBe(404);
  });

  it('filtre par groupe ; PATCH renomme ; 400 nom vide', async () => {
    const { groupId } = await seedStructure();
    await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: groupId, name: 'Loisirs' } });

    const cats = await json(await app.inject({ method: 'GET', url: `/api/categories?group_id=${groupId}` }));
    expect(cats.categories).toHaveLength(2);

    const renamed = await json(await app.inject({ method: 'PATCH', url: `/api/categories/${cats.categories[0].id}`, payload: { name: 'Alimentaire' } }));
    expect(renamed.category.name).toBe('Alimentaire');

    expect((await app.inject({ method: 'POST', url: '/api/groups', payload: { name: '' } })).statusCode).toBe(400);
  });
});

describe('Transactions — UC-04/05/06/11/12', () => {
  it('dépense : montant stocké négatif, enveloppe requise (422 sinon), compte inconnu (422)', async () => {
    const { accountId, categoryId } = await seedStructure();

    const expense = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-03-10', amount_mins: 1234, type: 'expense', note: 'courses' } });
    expect(expense.statusCode).toBe(201);
    expect((await json(expense)).transaction.amount_mins).toBe(-1234); // convention de signe FR-02

    const noCategory = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, date: '2026-03-10', amount_mins: 100, type: 'expense' } });
    expect(noCategory.statusCode).toBe(422);
    expect((await json(noCategory)).error.code).toBe('expense_without_category');

    const unknownAccount = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: 'nope', category_id: categoryId, date: '2026-03-10', amount_mins: 100, type: 'expense' } });
    expect(unknownAccount.statusCode).toBe(422);
    expect((await json(unknownAccount)).error.code).toBe('unknown_account');
  });

  it('revenu : positif, enveloppe optionnelle mais conservée ; transfert : même compte refusé (422), destination requise', async () => {
    const { accountId, categoryId } = await seedStructure();
    const other = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Épargne' } });
    const otherId = (await json(other)).account.id;

    const income = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, date: '2026-03-01', amount_mins: 200000, type: 'income', category_id: categoryId } });
    expect(income.statusCode).toBe(201);
    // YNAB4 conserve l'enveloppe sur les entrées catégorisées (netées dans Outflows).
    expect((await json(income)).transaction).toMatchObject({ amount_mins: 200000, category_id: categoryId });

    const incomeUnknown = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, date: '2026-03-01', amount_mins: 100, type: 'income', category_id: 'ignoré' } });
    expect(incomeUnknown.statusCode).toBe(422);
    expect((await json(incomeUnknown)).error.code).toBe('unknown_category');

    const sameAccount = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, transfer_account_id: accountId, date: '2026-03-01', amount_mins: 100, type: 'transfer' } });
    expect(sameAccount.statusCode).toBe(422);
    expect((await json(sameAccount)).error.code).toBe('same_account_transfer');

    const noTarget = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, date: '2026-03-01', amount_mins: 100, type: 'transfer' } });
    expect(noTarget.statusCode).toBe(422);
    expect((await json(noTarget)).error.code).toBe('transfer_target_required');

    const transfer = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, transfer_account_id: otherId, date: '2026-03-01', amount_mins: 5000, type: 'transfer' } });
    expect(transfer.statusCode).toBe(201);
    expect((await json(transfer)).transaction).toMatchObject({ amount_mins: 5000, category_id: null });
  });

  it('transfert catégorisé : enveloppe optionnelle conservée POST/PATCH, inconnue 422, retrait par null (SPEC-transfer-envelope)', async () => {
    const { accountId, categoryId } = await seedStructure();
    const other = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Livret A' } });
    const otherId = (await json(other)).account.id;

    // TE-4 : enveloppe optionnelle — fournie, elle est conservée à la création.
    const created = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, transfer_account_id: otherId, date: '2026-03-01', amount_mins: 50000, type: 'transfer', category_id: categoryId } });
    expect(created.statusCode).toBe(201);
    const id = (await json(created)).transaction.id;
    expect((await json(created)).transaction).toMatchObject({ type: 'transfer', category_id: categoryId });

    // TE-2 : le PATCH d'un transfert ne fige pas l'enveloppe à null (régression registre).
    const patched = await app.inject({ method: 'PATCH', url: `/api/transactions/${id}`, payload: { transfer_account_id: otherId, category_id: categoryId } });
    expect(patched.statusCode).toBe(200);
    expect((await json(patched)).transaction).toMatchObject({ category_id: categoryId, transfer_account_id: otherId });

    const unknown = await app.inject({ method: 'PATCH', url: `/api/transactions/${id}`, payload: { category_id: 'ignorée' } });
    expect(unknown.statusCode).toBe(422);
    expect((await json(unknown)).error.code).toBe('unknown_category');

    // Retrait de l'enveloppe : category_id null accepté (TE-2).
    const cleared = await app.inject({ method: 'PATCH', url: `/api/transactions/${id}`, payload: { category_id: null } });
    expect(cleared.statusCode).toBe(200);
    expect((await json(cleared)).transaction.category_id).toBeNull();
  });

  it('400 sur date/montant invalides', async () => {
    const { accountId, categoryId } = await seedStructure();
    const badDate = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-02-30', amount_mins: 100, type: 'expense' } });
    expect(badDate.statusCode).toBe(400);

    const badAmount = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-03-01', amount_mins: -5, type: 'expense' } });
    expect(badAmount.statusCode).toBe(400);

    const floatAmount = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-03-01', amount_mins: 10.5, type: 'expense' } });
    expect(floatAmount.statusCode).toBe(400);
  });

  it('payee (bénéficiaire) : POST/PATCH/GET et filtre q — CR-2 FR-10', async () => {
    const { accountId, categoryId } = await seedStructure();
    const created = await app.inject({
      method: 'POST',
      url: '/api/transactions',
      payload: { account_id: accountId, category_id: categoryId, date: '2026-03-10', amount_mins: 1234, type: 'expense', payee: 'Carrefour' },
    });
    expect(created.statusCode).toBe(201);
    expect((await json(created)).transaction.payee).toBe('Carrefour');

    const listed = await app.inject({ method: 'GET', url: '/api/transactions?q=carrefour' });
    expect((await json(listed)).transactions).toHaveLength(1);

    const patched = await app.inject({ method: 'PATCH', url: `/api/transactions/${(await json(created)).transaction.id}`, payload: { payee: 'Boucherie' } });
    expect((await json(patched)).transaction.payee).toBe('Boucherie');
  });

  it('filtres de liste : compte, catégorie, période, type, q — UC-11', async () => {
    const { accountId, categoryId } = await seedStructure();
    for (const [date, amount, type, note] of [
      ['2026-03-01', -1000, 'expense', 'courses marché'],
      ['2026-03-15', -2500, 'expense', 'restaurant'],
      ['2026-03-05', 200000, 'income', 'salaire'],
      ['2026-04-01', 500, 'transfer', null],
    ] as const) {
      const payload: Record<string, unknown> = { account_id: accountId, date, amount_mins: Math.abs(amount), type, note };
      if (type === 'expense') payload.category_id = categoryId;
      if (type === 'transfer') {
        const other = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'B' } });
        payload.transfer_account_id = (await json(other)).account.id;
      }
      await app.inject({ method: 'POST', url: '/api/transactions', payload });
    }

    expect((await json(await app.inject({ method: 'GET', url: '/api/transactions' }))).transactions).toHaveLength(4);
    expect((await json(await app.inject({ method: 'GET', url: `/api/transactions?type=income` }))).transactions).toHaveLength(1);
    expect((await json(await app.inject({ method: 'GET', url: `/api/transactions?from=2026-03-10&to=2026-03-31` }))).transactions).toHaveLength(1);
    expect((await json(await app.inject({ method: 'GET', url: `/api/transactions?q=MARCHÉ` }))).transactions).toHaveLength(1); // insensible à la casse
    expect((await json(await app.inject({ method: 'GET', url: `/api/transactions?category_id=${categoryId}` }))).transactions).toHaveLength(2);
  });

  it('PATCH change le type en re-dérivant le signe ; DELETE soft puis idempotent', async () => {
    const { accountId, categoryId } = await seedStructure();
    const created = await json(await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-03-01', amount_mins: 1234, type: 'expense' } }));
    const id = created.transaction.id;
    expect(created.transaction.amount_mins).toBe(-1234);

    const patched = await json(await app.inject({ method: 'PATCH', url: `/api/transactions/${id}`, payload: { type: 'income' } }));
    // signe re-dérivé (FR-02) ; l'enveloppe est conservée (YNAB4 la nette dans Outflows)
    expect(patched.transaction).toMatchObject({ type: 'income', amount_mins: 1234, category_id: categoryId });

    expect((await app.inject({ method: 'DELETE', url: `/api/transactions/${id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'DELETE', url: `/api/transactions/${id}` })).statusCode).toBe(204); // idempotent
    expect((await json(await app.inject({ method: 'GET', url: '/api/transactions' }))).transactions).toHaveLength(0);
    expect((await app.inject({ method: 'DELETE', url: '/api/transactions/inexistant' })).statusCode).toBe(404);
  });
});

describe('Budget mensuel — UC-07/08/09', () => {
  it('GET budget : alloué/dépensé/restant par enveloppe + totaux RTA', async () => {
    const { accountId, categoryId } = await seedStructure();
    await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-03-05', amount_mins: 15000, type: 'expense' } });
    await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, date: '2026-03-01', amount_mins: 60000, type: 'income' } });
    await app.inject({ method: 'PUT', url: '/api/budget/2026-03/allocations', payload: { allocations: [{ category_id: categoryId, allocated_mins: 40000 }] } });

    const budget = await json(await app.inject({ method: 'GET', url: '/api/budget/2026-03' }));
    expect(budget.month).toBe('2026-03');
    expect(budget.totals).toEqual({ income_mins: 60000, allocated_mins: 40000, ready_to_assign_mins: 20000 });
    expect(budget.groups).toHaveLength(1);
    expect(budget.groups[0].categories[0]).toMatchObject({ allocated_mins: 40000, spent_mins: 15000, remaining_mins: 25000, deleted: false });

    // Sans enveloppe Income catégorisée, le RTA YNAB4 est 0 (revenu non catégorisé exclu).
    const rta = await json(await app.inject({ method: 'GET', url: '/api/ready-to-assign/2026-03' }));
    expect(rta).toEqual({ month: '2026-03', income_mins: 0, allocated_mins: 40000, ready_to_assign_mins: -40000 });
  });

  it('RTA YNAB4 : income = this(M) + next(M−1) ; non catégorisé exclu ; budget.totals inchangé', async () => {
    const { accountId, categoryId } = await seedStructure();
    const incomeGroup = await json(await app.inject({ method: 'POST', url: '/api/groups', payload: { name: 'Income' } }));
    const thisCat = await json(await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: incomeGroup.group.id, name: 'Income:Available this month' } }));
    const nextCat = await json(await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: incomeGroup.group.id, name: 'Income:Available next month' } }));
    await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: thisCat.category.id, date: '2026-03-01', amount_mins: 30000, type: 'income' } });
    await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: nextCat.category.id, date: '2026-02-15', amount_mins: 20000, type: 'income' } });
    await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, date: '2026-03-01', amount_mins: 60000, type: 'income' } }); // non catégorisé : exclu du RTA
    await app.inject({ method: 'PUT', url: '/api/budget/2026-03/allocations', payload: { allocations: [{ category_id: categoryId, allocated_mins: 40000 }] } });

    const budget = await json(await app.inject({ method: 'GET', url: '/api/budget/2026-03' }));
    expect(budget.totals).toEqual({ income_mins: 90000, allocated_mins: 40000, ready_to_assign_mins: 50000 });
    const rta = await json(await app.inject({ method: 'GET', url: '/api/ready-to-assign/2026-03' }));
    expect(rta).toEqual({ month: '2026-03', income_mins: 50000, allocated_mins: 40000, ready_to_assign_mins: 10000 });
  });

  it('RTA négatif autorisé (règle d\'or : alerte sans blocage) — FR-18', async () => {
    const { accountId, categoryId } = await seedStructure();
    await app.inject({ method: 'PUT', url: '/api/budget/2026-03/allocations', payload: { allocations: [{ category_id: categoryId, allocated_mins: 80000 }] } });
    const rta = await json(await app.inject({ method: 'GET', url: '/api/ready-to-assign/2026-03' }));
    expect(rta.ready_to_assign_mins).toBe(-80000);
  });

  it('GET budget expose balance_mins carry-over chaîné (FR-3)', async () => {
    const { accountId, categoryId } = await seedStructure();
    await app.inject({ method: 'PUT', url: '/api/budget/2026-01/allocations', payload: { allocations: [{ category_id: categoryId, allocated_mins: 20000 }] } });
    await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-01-15', amount_mins: 5000, type: 'expense' } });
    await app.inject({ method: 'PUT', url: '/api/budget/2026-02/allocations', payload: { allocations: [{ category_id: categoryId, allocated_mins: 10000 }] } });

    const m1 = await json(await app.inject({ method: 'GET', url: '/api/budget/2026-01' }));
    expect(m1.groups[0].categories[0].balance_mins).toBe(15000);
    const m2 = await json(await app.inject({ method: 'GET', url: '/api/budget/2026-02' }));
    expect(m2.groups[0].categories[0].balance_mins).toBe(25000);
    const m3 = await json(await app.inject({ method: 'GET', url: '/api/budget/2026-03' }));
    expect(m3.groups[0].categories[0].balance_mins).toBe(25000);
  });

  it('PUT allocations remplace le mois ; 404 enveloppe inconnue ; 400 mois invalide', async () => {
    const { accountId, categoryId } = await seedStructure();
    const other = await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: (await json(await app.inject({ method: 'GET', url: '/api/groups' }))).groups[0].id, name: 'Loisirs' } });
    const otherId = (await json(other)).category.id;

    await app.inject({ method: 'PUT', url: '/api/budget/2026-03/allocations', payload: { allocations: [{ category_id: categoryId, allocated_mins: 10000 }, { category_id: otherId, allocated_mins: 5000 }] } });
    const replaced = await json(await app.inject({ method: 'PUT', url: '/api/budget/2026-03/allocations', payload: { allocations: [{ category_id: categoryId, allocated_mins: 20000 }] } }));
    expect(replaced.totals.allocated_mins).toBe(20000);

    expect((await app.inject({ method: 'PUT', url: '/api/budget/2026-03/allocations', payload: { allocations: [{ category_id: 'inconnue', allocated_mins: 100 }] } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/api/budget/2026-13' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/budget/pas-un-mois' })).statusCode).toBe(400);
    expect((await app.inject({ method: 'GET', url: '/api/ready-to-assign/2026-99' })).statusCode).toBe(400);
  });

  it('soft delete d\'une transaction se répercute sur le budget du mois — UC-12', async () => {
    const { accountId, categoryId } = await seedStructure();
    const created = await json(await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-03-05', amount_mins: 15000, type: 'expense' } }));
    await app.inject({ method: 'PUT', url: '/api/budget/2026-03/allocations', payload: { allocations: [{ category_id: categoryId, allocated_mins: 40000 }] } });

    let budget = await json(await app.inject({ method: 'GET', url: '/api/budget/2026-03' }));
    expect(budget.groups[0].categories[0].spent_mins).toBe(15000);

    await app.inject({ method: 'DELETE', url: `/api/transactions/${created.transaction.id}` });
    budget = await json(await app.inject({ method: 'GET', url: '/api/budget/2026-03' }));
    expect(budget.groups[0].categories[0].spent_mins).toBe(0);
    expect(budget.groups[0].categories[0].remaining_mins).toBe(40000);
  });
});

describe('YNAB4 flags — on_budget / cleared (U1)', () => {
  it('compte : on_budget défaut true, PATCH bascule le drapeau', async () => {
    const created = await json(await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Courant' } }));
    expect(created.account.on_budget).toBe(true);

    const patched = await json(await app.inject({ method: 'PATCH', url: `/api/accounts/${created.account.id}`, payload: { on_budget: false } }));
    expect(patched.account.on_budget).toBe(false);

    const listed = await json(await app.inject({ method: 'GET', url: '/api/accounts' }));
    expect(listed.accounts[0].on_budget).toBe(false);
  });

  it('transaction créée à la main : cleared défaut false, PATCH règle, GET liste le drapeau', async () => {
    const { accountId, categoryId } = await seedStructure();
    const created = await json(await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: accountId, category_id: categoryId, date: '2026-03-05', amount_mins: 1500, type: 'expense' } }));
    expect(created.transaction.cleared).toBe(false); // création manuelle → non réglée

    const patched = await json(await app.inject({ method: 'PATCH', url: `/api/transactions/${created.transaction.id}`, payload: { cleared: true } }));
    expect(patched.transaction.cleared).toBe(true);

    const listed = await json(await app.inject({ method: 'GET', url: '/api/transactions' }));
    expect(listed.transactions[0].cleared).toBe(true);
  });

  it('dépense sans enveloppe autorisée sur un compte hors budget (off-budget)', async () => {
    const acc = await json(await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Hors budget' } }));
    await app.inject({ method: 'PATCH', url: `/api/accounts/${acc.account.id}`, payload: { on_budget: false } });
    const t = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: acc.account.id, date: '2026-03-05', amount_mins: 1500, type: 'expense' } });
    expect(t.statusCode).toBe(201);
    expect((await json(t)).transaction.cleared).toBe(false);
  });

  it('400 sur drapeau non booléen (on_budget / cleared)', async () => {
    const acc = await json(await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'X' } }));
    expect((await app.inject({ method: 'PATCH', url: `/api/accounts/${acc.account.id}`, payload: { on_budget: 'yes' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PATCH', url: '/api/transactions/nope', payload: { cleared: 'yes' } })).statusCode).toBe(400);
  });
});

describe('Conventions d\'erreur', () => {
  it('format {"error":{"code","message"}} pour 404 et 400', async () => {
    const patch404 = await json(await app.inject({ method: 'PATCH', url: '/api/transactions/nope', payload: {} }));
    expect(patch404.error.code).toBe('not_found');
    expect(typeof patch404.error.message).toBe('string');

    const bad = await json(await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: '' } }));
    expect(bad.error.code).toBe('validation');
    expect(typeof bad.error.message).toBe('string');
  });
});