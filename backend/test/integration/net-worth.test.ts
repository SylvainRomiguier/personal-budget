/**
 * Route GET /api/reports/net-worth (SPEC.md §5) : contrat JSON snake_case,
 * 400 sur mois invalide, défauts 1er mois d'activité → mois courant, filtre comptes.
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
  return res.body ? JSON.parse(res.body) : null;
}

async function seed(): Promise<{ onId: string; offId: string }> {
  const on = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Courant', opening_balance_mins: 10000 } });
  const onId = (await json(on)).account.id;
  const off = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Credit', opening_balance_mins: 0 } });
  const offId = (await json(off)).account.id;
  await app.inject({ method: 'PATCH', url: `/api/accounts/${offId}`, payload: { on_budget: false } });
  // Une dépense sur compte du budget exige une enveloppe (règle métier 422) : on sème une catégorie.
  const group = await app.inject({ method: 'POST', url: '/api/groups', payload: { name: 'Vie courante' } });
  const groupId = (await json(group)).group.id;
  const category = await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: groupId, name: 'Courses' } });
  const categoryId = (await json(category)).category.id;
  await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: onId, category_id: categoryId, date: '2025-01-05', amount_mins: 2000, type: 'expense' } });
  await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: offId, date: '2025-01-06', amount_mins: 3000, type: 'expense' } });
  return { onId, offId };
}

describe('GET /api/reports/net-worth', () => {
  it('400 sur from/to invalide', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/reports/net-worth?from=2025-13' });
    expect(res.statusCode).toBe(400);
  });

  it('série mensuelle snake_case sur la période demandée', async () => {
    await seed();
    const res = await app.inject({ method: 'GET', url: '/api/reports/net-worth?from=2025-01&to=2025-02' });
    expect(res.statusCode).toBe(200);
    const body = await json(res);
    expect(body.months).toEqual([
      { month: '2025-01', assets_mins: 8000, debts_mins: 3000, net_worth_mins: 5000 },
      { month: '2025-02', assets_mins: 8000, debts_mins: 3000, net_worth_mins: 5000 },
    ]);
    expect(body.totals).toEqual({ assets_mins: 8000, debts_mins: 3000, net_worth_mins: 5000 });
  });

  it('filtre comptes via accounts=id,id', async () => {
    const { offId } = await seed();
    const res = await app.inject({ method: 'GET', url: `/api/reports/net-worth?from=2025-01&to=2025-01&accounts=${offId}` });
    const body = await json(res);
    expect(body.months).toEqual([{ month: '2025-01', assets_mins: 0, debts_mins: 3000, net_worth_mins: -3000 }]);
  });

  it('défauts : from = 1er mois d’activité, to = mois courant', async () => {
    await seed();
    const res = await app.inject({ method: 'GET', url: '/api/reports/net-worth' });
    const body = await json(res);
    const now = new Date();
    const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    expect(body.months[0].month).toBe('2025-01');
    expect(body.months[body.months.length - 1].month).toBe(current);
  });
});