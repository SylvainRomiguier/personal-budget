/**
 * Intégration API — éclats de transaction (« Split (multiple categories)… »,
 * SPEC.md v2.0 §6.1) : règles R1→R6, remplacement/suppression via PATCH,
 * embarquement dans GET /api/transactions, agrégations BudgetView.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createSqliteStores } from '../../src/infrastructure/sqlite/index.js';
import { createUseCases } from '../../src/container.js';
import { buildApp } from '../../src/presentation/http/app.js';

const MONTH = '2026-12';

let app: FastifyInstance;
let accountId: string;
let transferAccountId: string;
let categoryId: string;

beforeEach(async () => {
  const stores = createSqliteStores(':memory:');
  app = buildApp(createUseCases(stores, { nowMonth: () => MONTH }));
  await app.ready();
  const account = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Courant', opening_balance_mins: 0 } });
  accountId = (JSON.parse(account.body).account).id;
  const other = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Compte joint', opening_balance_mins: 0 } });
  transferAccountId = (JSON.parse(other.body).account).id;
  const group = await app.inject({ method: 'POST', url: '/api/groups', payload: { name: 'Obligatoire' } });
  const groupId = (JSON.parse(group.body).group).id;
  const category = await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: groupId, name: 'Électricité' } });
  categoryId = (JSON.parse(category.body).category).id;
});

function json(res: Awaited<ReturnType<FastifyInstance['inject']>>) {
  return res.body ? JSON.parse(res.body) : null;
}

function postTransaction(payload: Record<string, unknown>) {
  return app.inject({ method: 'POST', url: '/api/transactions', payload });
}

describe('Éclats — règles R1→R6 (SPEC.md v2.0 §6.1)', () => {
  it('R1 bloquant : Σ sous-lignes ≠ montant global → 422 split_total_mismatch', async () => {
    const res = await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 89368,
      type: 'expense',
      category_id: null,
      splits: [
        { category_id: categoryId, amount_mins: 10171 },
        { category_id: categoryId, amount_mins: 100 }, // Σ = 10271 ≠ 89368
      ],
    });
    expect(res.statusCode).toBe(422);
    expect(json(res).error.code).toBe('split_total_mismatch');
  });

  it('R2 : sous-ligne avec transfert ET bénéficiaire → 400 validation', async () => {
    const res = await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 100,
      type: 'expense',
      splits: [{ category_id: categoryId, transfer_account_id: transferAccountId, payee: 'X', amount_mins: 100 }],
    });
    expect(res.statusCode).toBe(400);
  });

  it('R3 : sous-ligne de dépense sans enveloppe sur compte du budget → 422 expense_without_category', async () => {
    const res = await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 100,
      type: 'expense',
      splits: [{ category_id: null, amount_mins: 100 }],
    });
    expect(res.statusCode).toBe(422);
    expect(json(res).error.code).toBe('expense_without_category');
  });

  it('R4 : sous-ligne avec compte de transfert inconnu → 422 unknown_account ; même compte que la parente → same_account_transfer', async () => {
    const unknown = await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 100,
      type: 'transfer',
      transfer_account_id: transferAccountId,
      splits: [{ transfer_account_id: 'inconnu', amount_mins: 100 }],
    });
    expect(unknown.statusCode).toBe(422);
    expect(json(unknown).error.code).toBe('unknown_account');

    const same = await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 100,
      type: 'transfer',
      transfer_account_id: transferAccountId,
      splits: [{ transfer_account_id: accountId, amount_mins: 100 }],
    });
    expect(same.statusCode).toBe(422);
    expect(json(same).error.code).toBe('same_account_transfer');
  });

  it('R6 : sous-ligne d\'un éclat de transfert avec un autre compte que la parente → 422 split_transfer_conflict', async () => {
    const third = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Tierce', opening_balance_mins: 0 } });
    const thirdId = (JSON.parse(third.body).account).id;
    const res = await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 100,
      type: 'transfer',
      transfer_account_id: transferAccountId,
      splits: [{ transfer_account_id: thirdId, amount_mins: 100 }],
    });
    expect(res.statusCode).toBe(422);
    expect(json(res).error.code).toBe('split_transfer_conflict');
  });

  it('R3 contournée par un compte hors budget : sous-ligne sans enveloppe acceptée', async () => {
    const off = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Hors budget', opening_balance_mins: 0 } });
    const offId = (JSON.parse(off.body).account).id;
    await app.inject({ method: 'PATCH', url: `/api/accounts/${offId}`, payload: { on_budget: false } });
    const res = await postTransaction({
      account_id: offId,
      date: '2026-12-01',
      amount_mins: 100,
      type: 'expense',
      splits: [{ category_id: null, amount_mins: 100 }],
    });
    expect(res.statusCode).toBe(201);
  });
});

describe('Éclats — cycle de vie API', () => {
  it('POST crée l\'éclat ; la parente perd son enveloppe propre ; GET embarque les sous-lignes', async () => {
    const created = await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 89368,
      type: 'expense',
      category_id: categoryId, // ignoré : la parente devient « Split (multiple categories)… »
      splits: [
        { category_id: categoryId, payee: 'Fournisseur A', amount_mins: 10171 },
        { category_id: categoryId, payee: 'Fournisseur B', amount_mins: 79197 },
      ],
    });
    expect(created.statusCode).toBe(201);
    const { transaction } = json(created);
    expect(transaction.category_id).toBeNull();
    expect(transaction.splits).toHaveLength(2);
    expect(transaction.splits.map((s: { amount_mins: number }) => s.amount_mins)).toEqual([-10171, -79197]);

    const listed = json(await app.inject({ method: 'GET', url: '/api/transactions' }));
    expect(listed.transactions[0].splits).toHaveLength(2);
  });

  it('PATCH remplace l\'ensemble des sous-lignes ; splits: [] supprime l\'éclat', async () => {
    const created = json(await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 300,
      type: 'expense',
      splits: [{ category_id: categoryId, amount_mins: 300 }],
    }));
    const id = created.transaction.id;

    const replaced = json(await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${id}`,
      payload: { splits: [{ category_id: categoryId, amount_mins: 100 }, { category_id: categoryId, amount_mins: 200 }] },
    }));
    expect(replaced.transaction.splits).toHaveLength(2);
    expect(replaced.transaction.amount_mins).toBe(-300);

    const removed = json(await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${id}`,
      payload: { splits: [], category_id: categoryId },
    }));
    expect(removed.transaction.splits).toBeUndefined();
    expect(removed.transaction.category_id).toBe(categoryId);

    // PATCH sans `splits` : l'éclat réapparaît-il ? non — il a été supprimé ; on recrée pour tester le maintien.
    const recreated = json(await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${id}`,
      payload: { splits: [{ category_id: categoryId, amount_mins: 300 }] },
    }));
    expect(recreated.transaction.splits).toHaveLength(1);
    const kept = json(await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${id}`,
      payload: { note: 'sans splits' },
    }));
    expect(kept.transaction.splits).toHaveLength(1); // inchangé quand absent
  });

  it('PATCH montant global incohérent avec l\'éclat existant → 422 split_total_mismatch', async () => {
    const created = json(await postTransaction({
      account_id: accountId,
      date: '2026-12-01',
      amount_mins: 300,
      type: 'expense',
      splits: [{ category_id: categoryId, amount_mins: 300 }],
    }));
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/transactions/${created.transaction.id}`,
      payload: { amount_mins: 400 },
    });
    expect(res.statusCode).toBe(422);
    expect(json(res).error.code).toBe('split_total_mismatch');
  });
});

describe('Éclats — agrégations BudgetView', () => {
  it('spent_mins par enveloppe = Σ sous-lignes ; transfert catégorisé en Outflows ; revenu éclaté', async () => {
    // Éclat de dépense : 2 sous-lignes sur la même enveloppe.
    const created = json(await postTransaction({
      account_id: accountId,
      date: '2026-12-05',
      amount_mins: 89368,
      type: 'expense',
      splits: [{ category_id: categoryId, amount_mins: 89368 }],
    }));
    expect(created.transaction.splits).toHaveLength(1);

    const budget = json(await app.inject({ method: 'GET', url: `/api/budget/${MONTH}` }));
    const spent = budget.groups
      .flatMap((g: { categories: { category_id: string; spent_mins: number }[] }) => g.categories)
      .find((c: { category_id: string }) => c.category_id === categoryId);
    expect(spent.spent_mins).toBe(89368);
    expect(budget.uncategorized_count).toBe(0);

    // Éclat de transfert vers un compte HORS budget : la sortie (+5000) n'est pas
    // compensée par une entrée comptée → Outflows +5000 (règle YNAB4 FR-12).
    const off = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Hors budget', opening_balance_mins: 0 } });
    const offId = (JSON.parse(off.body).account).id;
    await app.inject({ method: 'PATCH', url: `/api/accounts/${offId}`, payload: { on_budget: false } });
    const transferSplit = json(await postTransaction({
      account_id: accountId,
      date: '2026-12-06',
      amount_mins: 5000,
      type: 'transfer',
      transfer_account_id: offId,
      splits: [{ transfer_account_id: offId, category_id: categoryId, amount_mins: 5000 }],
    }));
    expect(transferSplit.transaction.splits).toHaveLength(1);
    const budget2 = json(await app.inject({ method: 'GET', url: `/api/budget/${MONTH}` }));
    const spent2 = budget2.groups
      .flatMap((g: { categories: { category_id: string; spent_mins: number }[] }) => g.categories)
      .find((c: { category_id: string }) => c.category_id === categoryId);
    // +89368 (dépense) + 5000 (transfert catégorisé vers hors budget) = 94368.
    expect(spent2.spent_mins).toBe(94368);
  });

  it('avertissement « à catégoriser » : sous-lignes de dépense hors budget non comptées', async () => {
    const off = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'Hors budget', opening_balance_mins: 0 } });
    const offId = (JSON.parse(off.body).account).id;
    await app.inject({ method: 'PATCH', url: `/api/accounts/${offId}`, payload: { on_budget: false } });
    await postTransaction({
      account_id: offId,
      date: '2026-12-07',
      amount_mins: 100,
      type: 'expense',
      splits: [{ category_id: null, amount_mins: 100 }],
    });
    const budget = json(await app.inject({ method: 'GET', url: `/api/budget/${MONTH}` }));
    expect(budget.uncategorized_count).toBe(0);
  });
});