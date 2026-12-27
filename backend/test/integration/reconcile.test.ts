/**
 * Intégration API — réconciliation d'un compte (SPEC.md v3.0 §6.1).
 * Couvre R3→R7 : solde conforme, ajustement dépense/revenu, cadenas (reconciled),
 * non réglées intouchées (même antérieures), contributions des transferts, 404/400.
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

/** Crée un compte et retourne son identifiant. */
async function seedAccount(opening = 0, onBudget = true): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/accounts',
    payload: { name: 'Courant', opening_balance_mins: opening, on_budget: onBudget },
  });
  return (await json(res)).account.id;
}

/** Enveloppe valide pour les dépenses saisies à la main sur un compte du budget (FR-10). */
async function seedCategory(): Promise<string> {
  const g = await app.inject({ method: 'POST', url: '/api/groups', payload: { name: 'Vie courante' } });
  const groupId = (await json(g)).group.id;
  const c = await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: groupId, name: 'Courses' } });
  return (await json(c)).category.id;
}

async function addTx(accountId: string, patch: Record<string, unknown>): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/transactions',
    payload: { account_id: accountId, date: '2026-12-01', amount_mins: 1000, type: 'expense', ...patch },
  });
  const res2 = res.statusCode === 201 ? res : null;
  if (!res2) throw new Error(`create failed: ${res.statusCode} ${res.body}`);
  return (await json(res2)).transaction.id;
}

async function setCleared(id: string, cleared: boolean): Promise<void> {
  await app.inject({ method: 'PATCH', url: `/api/transactions/${id}`, payload: { cleared } });
}

async function txs(accountId: string): Promise<Record<string, unknown>[]> {
  return (await json(await app.inject({ method: 'GET', url: `/api/transactions?account_id=${accountId}` }))).transactions;
}

describe('POST /api/accounts/:id/reconcile — SPEC.md v3.0', () => {
  it('solde conforme : aucun ajustement, cadenas sur les réglées, non réglées intouchées', async () => {
    const acc = await seedAccount(0);
    const cat = await seedCategory();
    const e1 = await addTx(acc, { amount_mins: 1000, note: 'courses', category_id: cat });
    const e2 = await addTx(acc, { amount_mins: 500, note: 'loisir', category_id: cat }); // non réglée
    const i1 = await addTx(acc, { amount_mins: 200000, type: 'income', note: 'salaire' });
    await setCleared(e1, true);
    await setCleared(i1, true);

    const res = await app.inject({
      method: 'POST',
      url: `/api/accounts/${acc}/reconcile`,
      payload: { date: '2026-12-26', balance_mins: 199000 }, // 0 + (-1000) + 200000
    });
    expect(res.statusCode).toBe(200);
    const body = await json(res);
    expect(body.adjustment).toBeNull();
    expect(body.difference_mins).toBe(0);

    const rows = await txs(acc);
    const byId = new Map(rows.map((t) => [t.id as string, t]));
    expect(byId.get(e1)).toMatchObject({ cleared: true, reconciled: true });
    expect(byId.get(i1)).toMatchObject({ cleared: true, reconciled: true });
    // R6 : la non réglée reste non réglée et non verrouillée, même si sa date est antérieure.
    expect(byId.get(e2)).toMatchObject({ cleared: false, reconciled: false });
  });

  it('écart négatif : ajustement dépense signé, réglé, verrouillé, daté de la saisie', async () => {
    const acc = await seedAccount(0);
    const cat = await seedCategory();
    const e1 = await addTx(acc, { amount_mins: 1000, category_id: cat }); // dépense → stockée -1000 (FR-02)
    await setCleared(e1, true);

    const res = await app.inject({
      method: 'POST',
      url: `/api/accounts/${acc}/reconcile`,
      payload: { date: '2026-12-31', balance_mins: -5000 }, // référence -1000 → écart -4000
    });
    expect(res.statusCode).toBe(200);
    const body = await json(res);
    expect(body.difference_mins).toBe(-4000);
    expect(body.adjustment).toMatchObject({
      type: 'expense',
      amount_mins: -4000,
      date: '2026-12-31',
      cleared: true,
      reconciled: true,
      source: 'reconciliation',
      payee: 'Ajustement de rapprochement',
      // R7 : la création n'est pas bloquée sans enveloppe ; l'UI avertit (« à classer »).
      category_id: null,
    });
    expect(body.adjustment.note).toContain('réconciliation au 2026-12-31');

    const rows = await txs(acc);
    expect(rows).toHaveLength(2);
    expect(rows.every((t) => t.reconciled === true)).toBe(true);
  });

  it('écart positif : ajustement revenu signé (FR-02)', async () => {
    const acc = await seedAccount(0);
    const res = await app.inject({
      method: 'POST',
      url: `/api/accounts/${acc}/reconcile`,
      payload: { date: '2026-12-26', balance_mins: 2500 },
    });
    const body = await json(res);
    expect(body.difference_mins).toBe(2500);
    expect(body.adjustment).toMatchObject({ type: 'income', amount_mins: 2500, cleared: true, reconciled: true });
  });

  it('R3 : solde de référence inclut le solde d’ouverture et les transferts (B1)', async () => {
    const a = await seedAccount(10000);
    const b = await seedAccount(0);
    // transfert réglé A→B : contribution -1000 pour A, +1000 pour B.
    const tr = await app.inject({
      method: 'POST',
      url: '/api/transactions',
      payload: { account_id: a, transfer_account_id: b, date: '2026-12-01', amount_mins: 1000, type: 'transfer' },
    });
    expect(tr.statusCode).toBe(201);
    await setCleared((await json(tr)).transaction.id, true);

    // A : 10000 (ouverture) - 1000 (transfert réglé) = 9000 → conforme.
    const resA = await app.inject({
      method: 'POST',
      url: `/api/accounts/${a}/reconcile`,
      payload: { date: '2026-12-26', balance_mins: 9000 },
    });
    expect((await json(resA)).adjustment).toBeNull();

    // B : 0 + 1000 = 1000 ; saisie 1200 → écart +200 revenu.
    const resB = await app.inject({
      method: 'POST',
      url: `/api/accounts/${b}/reconcile`,
      payload: { date: '2026-12-26', balance_mins: 1200 },
    });
    const bodyB = await json(resB);
    expect(bodyB.difference_mins).toBe(200);
    expect(bodyB.adjustment.type).toBe('income');
  });

  it('404 sur compte inconnu ; 400 sur date invalide ou montant non entier', async () => {
    const missing = await app.inject({
      method: 'POST',
      url: '/api/accounts/inconnu/reconcile',
      payload: { date: '2026-12-26', balance_mins: 0 },
    });
    expect(missing.statusCode).toBe(404);

    const acc = await seedAccount(0);
    const badDate = await app.inject({
      method: 'POST',
      url: `/api/accounts/${acc}/reconcile`,
      payload: { date: '2026-02-30', balance_mins: 0 },
    });
    expect(badDate.statusCode).toBe(400);

    const badAmount = await app.inject({
      method: 'POST',
      url: `/api/accounts/${acc}/reconcile`,
      payload: { date: '2026-12-26', balance_mins: 1.5 },
    });
    expect(badAmount.statusCode).toBe(400);
  });

  it('le PATCH transaction reste inchangé et n’écrit jamais reconciled', async () => {
    const acc = await seedAccount(0);
    const cat = await seedCategory();
    const e1 = await addTx(acc, { amount_mins: 1000, category_id: cat });
    await setCleared(e1, true);
    await app.inject({
      method: 'POST',
      url: `/api/accounts/${acc}/reconcile`,
      payload: { date: '2026-12-26', balance_mins: -1000 },
    });
    // PATCH date : ne doit pas lever de cadenas supplémentaire ni changer reconciled.
    const patch = await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${e1}`,
      payload: { date: '2026-12-05' },
    });
    expect(patch.statusCode).toBe(200);
    const t = (await json(patch)).transaction;
    expect(t).toMatchObject({ reconciled: true, cleared: true });
  });
});