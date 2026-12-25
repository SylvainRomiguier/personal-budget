/**
 * Repository SQLite — sous-lignes d'éclats (« Split (multiple categories)… »,
 * SPEC.md v2.0 §6.1, migration v8). Remplacement en lot par transaction : le cas
 * d'usage enveloppe insert(parent) + replaceFor dans une transaction SQLite.
 */
import { randomUUID } from 'node:crypto';
import type { SqlDatabase } from '../database.js';
import type { SplitLine } from '../../../domain/entities.js';
import type { SplitRepository } from '../../../application/ports/out.js';

interface SplitRow {
  id: string;
  transaction_id: string;
  position: number;
  category_id: string | null;
  transfer_account_id: string | null;
  payee: string | null;
  amount_mins: number;
}

function toSplitLine(row: SplitRow): SplitLine {
  return {
    id: row.id,
    transactionId: row.transaction_id,
    position: row.position,
    categoryId: row.category_id,
    transferAccountId: row.transfer_account_id,
    payee: row.payee,
    amountMins: row.amount_mins,
  };
}

export class SqliteSplitRepository implements SplitRepository {
  constructor(private readonly db: SqlDatabase) {}

  replaceFor(transactionId: string, lines: ReadonlyArray<SplitLine>): void {
    this.db.prepare('DELETE FROM transaction_splits WHERE transaction_id = ?').run(transactionId);
    if (lines.length === 0) return;
    const stmt = this.db.prepare(
      `INSERT INTO transaction_splits (id, transaction_id, position, category_id, transfer_account_id, payee, amount_mins)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    lines.forEach((line, index) => {
      stmt.run(
        line.id || randomUUID(),
        transactionId,
        line.position ?? index,
        line.categoryId,
        line.transferAccountId,
        line.payee,
        line.amountMins,
      );
    });
  }

  listForTransactionIds(ids: readonly string[]): SplitLine[] {
    if (ids.length === 0) return [];
    // IN entièrement paramétré : le tableau d'ids passe en paramètre JSON lié,
    // déplié par json_each (aucune interpolation dans le SQL).
    const rows = this.db
      .prepare(
        `SELECT * FROM transaction_splits
         WHERE transaction_id IN (SELECT value FROM json_each(?))
         ORDER BY transaction_id, position`,
      )
      .all(JSON.stringify(ids)) as SplitRow[];
    return rows.map(toSplitLine);
  }

  listAll(): SplitLine[] {
    const rows = this.db
      .prepare('SELECT * FROM transaction_splits ORDER BY transaction_id, position')
      .all() as SplitRow[];
    return rows.map(toSplitLine);
  }
}