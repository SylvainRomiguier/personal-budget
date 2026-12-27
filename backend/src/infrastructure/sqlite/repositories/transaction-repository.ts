/**
 * Repository SQLite — transactions (UC-04..UC-06, UC-11, UC-12).
 */
import type { SqlDatabase } from '../database.js';
import type { Transaction } from '../../../domain/entities.js';
import type { TransactionFilter, TransactionRepository } from '../../../application/ports/out.js';
import type { TransactionSource, TransactionType } from '../../../domain/value-objects/mins.js';

interface TransactionRow {
  id: string;
  account_id: string;
  category_id: string | null;
  transfer_account_id: string | null;
  date: string;
  amount_mins: number;
  type: TransactionType;
  note: string | null;
  payee: string | null;
  source: TransactionSource;
  cleared: number;
  reconciled: number;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
}

function toTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    accountId: row.account_id,
    categoryId: row.category_id,
    transferAccountId: row.transfer_account_id,
    date: row.date,
    amountMins: row.amount_mins,
    type: row.type,
    note: row.note,
    payee: row.payee,
    source: row.source,
    cleared: row.cleared === 1,
    reconciled: row.reconciled === 1,
    deletedAt: row.deleted_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SqliteTransactionRepository implements TransactionRepository {
  constructor(private readonly db: SqlDatabase) {
    // LIKE de SQLite est insensible à la casse pour l'ASCII seulement ; pour le français
    // (accents), on fournit une fonction lower Unicode déterministe (FR-13 : q insensible à la casse).
    this.db.function(
      'unicode_lower',
      { deterministic: true },
      (s: string | null) => (s === null ? null : s.toLowerCase()),
    );
  }

  insert(t: Transaction): void {
    this.db
      .prepare(
        `INSERT INTO transactions (id, account_id, category_id, transfer_account_id, date, amount_mins, type, note, payee, source, cleared, reconciled, deleted_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        t.id, t.accountId, t.categoryId, t.transferAccountId, t.date,
        t.amountMins, t.type, t.note, t.payee, t.source, t.cleared ? 1 : 0, t.reconciled ? 1 : 0, t.deletedAt, t.createdAt, t.updatedAt,
      );
  }

  update(id: string, patch: Partial<Omit<Transaction, 'id' | 'createdAt'>>): void {
    const columns: Record<string, unknown> = {
      account_id: patch.accountId,
      category_id: patch.categoryId,
      transfer_account_id: patch.transferAccountId,
      date: patch.date,
      amount_mins: patch.amountMins,
      type: patch.type,
      note: patch.note,
      payee: patch.payee,
      source: patch.source,
      cleared: patch.cleared === undefined ? undefined : Number(patch.cleared),
      reconciled: patch.reconciled === undefined ? undefined : Number(patch.reconciled),
      deleted_at: patch.deletedAt,
      updated_at: patch.updatedAt,
    };
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [col, value] of Object.entries(columns)) {
      if (value !== undefined) {
        sets.push(`${col} = ?`);
        params.push(value);
      }
    }
    if (sets.length === 0) return;
    params.push(id);
    const result = this.db.prepare(`UPDATE transactions SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    if (result.changes === 0) throw new Error(`transactions not found: ${id}`);
  }

  softDelete(id: string, deletedAt: string): void {
    this.db
      .prepare('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL')
      .run(deletedAt, deletedAt, id);
  }

  findById(id: string): Transaction | null {
    const row = this.db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as TransactionRow | undefined;
    return row ? toTransaction(row) : null;
  }

  list(filter: TransactionFilter): Transaction[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (!filter.includeDeleted) where.push('deleted_at IS NULL');
    if (filter.accountId !== undefined) {
      // C3 : le registre d'un compte montre aussi les transferts dont il est destinataire.
      where.push('(account_id = ? OR (type = \'transfer\' AND transfer_account_id = ?))');
      params.push(filter.accountId, filter.accountId);
    }
    if (filter.categoryId !== undefined) {
      where.push('category_id = ?');
      params.push(filter.categoryId);
    }
    if (filter.from !== undefined) {
      where.push('date >= ?');
      params.push(filter.from);
    }
    if (filter.to !== undefined) {
      where.push('date <= ?');
      params.push(filter.to);
    }
    if (filter.type !== undefined) {
      where.push('type = ?');
      params.push(filter.type);
    }
    if (filter.q !== undefined && filter.q !== '') {
      where.push('(unicode_lower(note) LIKE \'%\' || unicode_lower(?) || \'%\' OR unicode_lower(payee) LIKE \'%\' || unicode_lower(?) || \'%\')');
      params.push(filter.q, filter.q);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const sql = `SELECT * FROM transactions ${whereSql} ORDER BY date DESC, created_at DESC, id DESC`;
    return (this.db.prepare(sql).all(...params) as TransactionRow[]).map(toTransaction);
  }
}