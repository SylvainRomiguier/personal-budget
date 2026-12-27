/**
 * Intégration — repositories SQLite en mémoire (:memory:).
 * Couvre FR-03/04/05 (comptes), FR-07/08/09 (groupes/enveloppes),
 * FR-13 (filtres transactions), FR-15 (allocations).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSqliteStores, type SqliteStores } from '../../src/infrastructure/sqlite/index.js';

let stores: SqliteStores;

beforeEach(() => {
  stores = createSqliteStores(':memory:');
});

describe('SqliteAccountRepository', () => {
  it('insère, liste, met à jour, clôture (soft) — FR-03/04/05', () => {
    const repo = stores.accounts;
    repo.insert({ id: 'a1', name: 'Courant', openingBalanceMins: 10000, position: 0, onBudget: true, bankId: null, closedAt: null });
    repo.insert({ id: 'a2', name: 'Livret', openingBalanceMins: -500, position: 1, onBudget: true, bankId: null, closedAt: null });

    expect(repo.list({}).map((a) => a.id)).toEqual(['a1', 'a2']);
    expect(repo.list({ includeClosed: true })).toHaveLength(2);

    repo.update('a1', { openingBalanceMins: 20000 });
    expect(repo.findById('a1')?.openingBalanceMins).toBe(20000);

    repo.update('a1', { name: 'Courant principal' });
    expect(repo.findById('a1')?.name).toBe('Courant principal');

    const closedAt = '2026-03-01T00:00:00.000Z';
    repo.close('a2', closedAt);
    expect(repo.findById('a2')?.closedAt).toBe(closedAt);
    expect(repo.list({})).toHaveLength(1); // clôturé exclu par défaut
    expect(repo.list({ includeClosed: true })).toHaveLength(2);
  });

  it('findById sur un id inconnu renvoie null', () => {
    expect(stores.accounts.findById('nope')).toBeNull();
  });

  it('on_budget : défaut true, PATCH via update bascule le drapeau (YNAB4 off-budget)', () => {
    const repo = stores.accounts;
    repo.insert({ id: 'a1', name: 'Courant', openingBalanceMins: 0, position: 0, onBudget: true, bankId: null, closedAt: null });
    expect(repo.findById('a1')?.onBudget).toBe(true);

    repo.update('a1', { onBudget: false });
    expect(repo.findById('a1')?.onBudget).toBe(false);
    // autres champs inchangés
    expect(repo.findById('a1')?.name).toBe('Courant');
  });
});

describe('SqliteCategoryRepository — groupes & enveloppes', () => {
  it('CRUD de base — FR-07/08', () => {
    const repo = stores.categories;
    repo.insertGroup({ id: 'g1', name: 'Vie courante', position: 0, deletedAt: null });
    repo.insertCategory({ id: 'c1', groupId: 'g1', name: 'Courses', position: 0, deletedAt: null });
    repo.insertCategory({ id: 'c2', groupId: 'g1', name: 'Loisirs', position: 1, deletedAt: null });

    expect(repo.listGroups({}).map((g) => g.id)).toEqual(['g1']);
    expect(repo.listCategories({}).map((c) => c.id)).toEqual(['c1', 'c2']);
    expect(repo.listCategories({ groupId: 'g1' })).toHaveLength(2);

    repo.updateGroup('g1', 'Vie quotidienne');
    expect(repo.findGroupById('g1')?.name).toBe('Vie quotidienne');

    repo.updateCategory('c1', 'Alimentaire');
    expect(repo.findCategoryById('c1')?.name).toBe('Alimentaire');
  });

  it('soft delete en cascade du groupe vers ses enveloppes — FR-07/09', () => {
    const repo = stores.categories;
    repo.insertGroup({ id: 'g1', name: 'G1', position: 0, deletedAt: null });
    repo.insertGroup({ id: 'g2', name: 'G2', position: 1, deletedAt: null });
    repo.insertCategory({ id: 'c1', groupId: 'g1', name: 'C1', position: 0, deletedAt: null });
    repo.insertCategory({ id: 'c2', groupId: 'g2', name: 'C2', position: 0, deletedAt: null });

    repo.softDeleteGroup('g1', '2026-03-01T00:00:00.000Z');

    expect(repo.listGroups({})).toHaveLength(1); // g1 masqué
    expect(repo.listGroups({ includeDeleted: true })).toHaveLength(2);
    expect(repo.findGroupById('g1')?.deletedAt).toBe('2026-03-01T00:00:00.000Z');
    expect(repo.listCategories({})).toHaveLength(1); // c1 cascadé (soft), c2 intact
    expect(repo.findCategoryById('c1')?.deletedAt).toBe('2026-03-01T00:00:00.000Z');
    expect(repo.findCategoryById('c2')?.deletedAt).toBeNull();

    repo.softDeleteCategory('c2', '2026-03-02T00:00:00.000Z');
    expect(repo.listCategories({})).toHaveLength(0);
    expect(repo.listCategories({ includeDeleted: true })).toHaveLength(2);
  });
});

describe('SqliteTransactionRepository — filtres (FR-13)', () => {
  beforeEach(() => {
    stores.accounts.insert({ id: 'a1', name: 'A', openingBalanceMins: 0, position: 0, onBudget: true, bankId: null, closedAt: null });
    stores.accounts.insert({ id: 'a2', name: 'B', openingBalanceMins: 0, position: 1, onBudget: true, bankId: null, closedAt: null });
    stores.categories.insertGroup({ id: 'g1', name: 'G', position: 0, deletedAt: null });
    stores.categories.insertCategory({ id: 'c1', groupId: 'g1', name: 'C1', position: 0, deletedAt: null });
  });

  const base = {
    id: '', accountId: 'a1', categoryId: null as string | null, transferAccountId: null as string | null,
    date: '2026-03-10', amountMins: 0, type: 'expense' as const, note: null as string | null,
    payee: null as string | null,
    source: 'manual' as const,
    cleared: true,
    reconciled: false,
    deletedAt: null as string | null, createdAt: '2026-03-10T00:00:00.000Z', updatedAt: '2026-03-10T00:00:00.000Z',
  };

  function seed() {
    const repo = stores.transactions;
    repo.insert({ ...base, id: 't1', type: 'expense', amountMins: -1000, categoryId: 'c1', date: '2026-03-01', note: 'courses marché' });
    repo.insert({ ...base, id: 't2', type: 'expense', amountMins: -2500, categoryId: 'c1', date: '2026-03-15', note: 'restaurant' });
    repo.insert({ ...base, id: 't3', type: 'income', amountMins: 200000, accountId: 'a2', date: '2026-03-05', note: 'salaire' });
    repo.insert({ ...base, id: 't4', type: 'transfer', amountMins: 5000, accountId: 'a1', transferAccountId: 'a2', date: '2026-04-01' });
    repo.insert({ ...base, id: 't5', type: 'expense', amountMins: -9999, categoryId: 'c1', date: '2026-03-20', deletedAt: '2026-03-21T00:00:00.000Z' });
  }

  it('liste tout (soft-supprimées exclues), tri date desc', () => {
    seed();
    const all = stores.transactions.list({});
    // t5 soft-supprimée exclue ; tri date décroissante : t4 (04-01), t2 (03-15), t3 (03-05), t1 (03-01)
    expect(all.map((t) => t.id)).toEqual(['t4', 't2', 't3', 't1']);
  });

  it('filtre par compte, catégorie, type, période, texte — FR-13', () => {
    seed();
    // C3 : le filtre accountId inclut les transferts dont le compte est destinataire : t4 (transfer_account_id=a2)
    expect(stores.transactions.list({ accountId: 'a2' }).map((t) => t.id).sort()).toEqual(['t3', 't4']);
    expect(stores.transactions.list({ categoryId: 'c1' }).map((t) => t.id).sort()).toEqual(['t1', 't2']);
    expect(stores.transactions.list({ type: 'income' }).map((t) => t.id)).toEqual(['t3']);
    expect(stores.transactions.list({ from: '2026-03-10', to: '2026-03-31' }).map((t) => t.id).sort()).toEqual(['t2']);
    expect(stores.transactions.list({ q: 'Marché' }).map((t) => t.id)).toEqual(['t1']); // insensible à la casse
    expect(stores.transactions.list({ includeDeleted: true }).map((t) => t.id).sort()).toEqual(['t1', 't2', 't3', 't4', 't5']);
  });

  it('update patche seulement les champs fournis ; softDelete idempotent', () => {
    seed();
    stores.transactions.update('t1', { amountMins: -1500, note: 'courses' });
    expect(stores.transactions.findById('t1')).toMatchObject({ amountMins: -1500, note: 'courses' });
    expect(stores.transactions.findById('t1')?.date).toBe('2026-03-01'); // inchangé

    stores.transactions.softDelete('t2', '2026-03-16T00:00:00.000Z');
    expect(stores.transactions.findById('t2')?.deletedAt).toBe('2026-03-16T00:00:00.000Z');
    stores.transactions.softDelete('t2', '2026-03-17T00:00:00.000Z'); // idempotent
    expect(stores.transactions.findById('t2')?.deletedAt).toBe('2026-03-16T00:00:00.000Z');
  });
});

describe('SqliteAllocationRepository — remplacement mensuel (FR-15)', () => {
  it('replaceForMonth remplace intégralement les allocations du mois', () => {
    stores.categories.insertGroup({ id: 'g1', name: 'G', position: 0, deletedAt: null });
    stores.categories.insertCategory({ id: 'c1', groupId: 'g1', name: 'C1', position: 0, deletedAt: null });
    stores.categories.insertCategory({ id: 'c2', groupId: 'g1', name: 'C2', position: 1, deletedAt: null });

    stores.allocations.replaceForMonth('2026-03', [
      { categoryId: 'c1', allocatedMins: 10000 },
      { categoryId: 'c2', allocatedMins: 5000 },
    ]);
    expect(stores.allocations.listForMonth('2026-03')).toHaveLength(2);

    stores.allocations.replaceForMonth('2026-03', [{ categoryId: 'c1', allocatedMins: 20000 }]);
    const after = stores.allocations.listForMonth('2026-03');
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ categoryId: 'c1', allocatedMins: 20000, month: '2026-03' });

    expect(stores.allocations.listForMonth('2026-04')).toHaveLength(0);
  });
});