/**
 * Repository SQLite — comptes (UC-01, UC-10).
 * Implémente le port AccountRepository (D : le domaine ne connaît que l'interface).
 */
import type { SqlDatabase } from '../database.js';
import type { Account } from '../../../domain/entities.js';
import type { AccountRepository } from '../../../application/ports/out.js';
import type { Mins } from '../../../domain/value-objects/mins.js';

interface AccountRow {
  id: string;
  name: string;
  opening_balance_mins: number;
  position: number;
  on_budget: number;
  bank_id: string | null;
  closed_at: string | null;
}

function toAccount(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    openingBalanceMins: row.opening_balance_mins,
    position: row.position,
    onBudget: row.on_budget === 1,
    bankId: row.bank_id,
    closedAt: row.closed_at,
  };
}

export class SqliteAccountRepository implements AccountRepository {
  constructor(private readonly db: SqlDatabase) {}

  insert(account: Account): void {
    this.db
      .prepare('INSERT INTO accounts (id, name, opening_balance_mins, position, on_budget, bank_id, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(account.id, account.name, account.openingBalanceMins, account.position, account.onBudget ? 1 : 0, account.bankId, account.closedAt);
  }

  update(id: string, patch: { name?: string; openingBalanceMins?: Mins; onBudget?: boolean; bankId?: string | null }): void {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.name !== undefined) {
      sets.push('name = ?');
      params.push(patch.name);
    }
    if (patch.openingBalanceMins !== undefined) {
      sets.push('opening_balance_mins = ?');
      params.push(patch.openingBalanceMins);
    }
    if (patch.onBudget !== undefined) {
      sets.push('on_budget = ?');
      params.push(patch.onBudget ? 1 : 0);
    }
    if (patch.bankId !== undefined) {
      sets.push('bank_id = ?');
      params.push(patch.bankId);
    }
    if (sets.length === 0) return;
    params.push(id);
    const result = this.db.prepare(`UPDATE accounts SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    if (result.changes === 0) {
      // NotFoundError mappé en amont par les use cases ; défense en profondeur ici.
      throw new Error(`accounts not found: ${id}`);
    }
  }

  close(id: string, closedAt: string): void {
    this.db.prepare('UPDATE accounts SET closed_at = ? WHERE id = ?').run(closedAt, id);
  }

  list(opts: { includeClosed?: boolean }): Account[] {
    const sql = opts.includeClosed
      ? 'SELECT * FROM accounts ORDER BY position, id'
      : 'SELECT * FROM accounts WHERE closed_at IS NULL ORDER BY position, id';
    return (this.db.prepare(sql).all() as AccountRow[]).map(toAccount);
  }

  findById(id: string): Account | null {
    const row = this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
    return row ? toAccount(row) : null;
  }
}