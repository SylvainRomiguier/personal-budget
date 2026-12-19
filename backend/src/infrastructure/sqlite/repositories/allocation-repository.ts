/**
 * Repository SQLite — allocations budgétaires mensuelles (UC-07, UC-08).
 */
import { randomUUID } from 'node:crypto';
import type { SqlDatabase } from '../database.js';
import type { Allocation } from '../../../domain/entities.js';
import type { AllocationRepository } from '../../../application/ports/out.js';
import type { Mins } from '../../../domain/value-objects/mins.js';

interface AllocationRow {
  id: string;
  category_id: string;
  month: string;
  allocated_mins: number;
}

function toAllocation(row: AllocationRow): Allocation {
  return { id: row.id, categoryId: row.category_id, month: row.month, allocatedMins: row.allocated_mins };
}

export class SqliteAllocationRepository implements AllocationRepository {
  constructor(private readonly db: SqlDatabase) {}

  replaceForMonth(month: string, allocations: ReadonlyArray<{ categoryId: string; allocatedMins: Mins }>): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('DELETE FROM budget_allocations WHERE month = ?').run(month);
      const insert = this.db.prepare(
        'INSERT INTO budget_allocations (id, category_id, month, allocated_mins) VALUES (?, ?, ?, ?)',
      );
      for (const a of allocations) {
        insert.run(randomUUID(), a.categoryId, month, a.allocatedMins);
      }
    });
    tx();
  }

  listForMonth(month: string): Allocation[] {
    return (this.db.prepare('SELECT * FROM budget_allocations WHERE month = ? ORDER BY category_id').all(month) as AllocationRow[])
      .map(toAllocation);
  }

  listAll(): Allocation[] {
    return (this.db.prepare('SELECT * FROM budget_allocations ORDER BY month, category_id').all() as AllocationRow[])
      .map(toAllocation);
  }
}