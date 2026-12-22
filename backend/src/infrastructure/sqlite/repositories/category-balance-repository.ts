/**
 * Repository SQLite — snapshot de la colonne « Category Balance » de l'export
 * Budget YNAB4 (décision utilisateur : la colonne SOLDE de l'app affiche exactement
 * la valeur importée pour les mois couverts par l'export).
 */
import { randomUUID } from 'node:crypto';
import type { SqlDatabase } from '../database.js';
import type { CategoryBalanceRepository } from '../../../application/ports/out.js';
import type { Mins } from '../../../domain/value-objects/mins.js';

interface CategoryBalanceRow {
  id: string;
  category_id: string;
  month: string;
  balance_mins: number;
}

export class SqliteCategoryBalanceRepository implements CategoryBalanceRepository {
  constructor(private readonly db: SqlDatabase) {}

  replaceForMonth(month: string, balances: ReadonlyArray<{ categoryId: string; balanceMins: Mins }>): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM category_balances WHERE month = ?').run(month);
      const insert = this.db.prepare(
        'INSERT INTO category_balances (id, category_id, month, balance_mins) VALUES (?, ?, ?, ?)',
      );
      for (const b of balances) {
        insert.run(randomUUID(), b.categoryId, month, b.balanceMins);
      }
    });
    tx();
  }

  listForMonth(month: string): Array<{ categoryId: string; balanceMins: Mins }> {
    return (this.db.prepare('SELECT * FROM category_balances WHERE month = ? ORDER BY category_id').all(month) as CategoryBalanceRow[])
      .map((row) => ({ categoryId: row.category_id, balanceMins: row.balance_mins }));
  }

  listAll(): Array<{ categoryId: string; month: string; balanceMins: Mins }> {
    return (this.db.prepare('SELECT * FROM category_balances ORDER BY month, category_id').all() as CategoryBalanceRow[])
      .map((row) => ({ categoryId: row.category_id, month: row.month, balanceMins: row.balance_mins }));
  }
}