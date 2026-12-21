/**
 * Repository SQLite — suivi des imports CSV (déduplication par empreinte).
 */
import { randomUUID } from 'node:crypto';
import type { SqlDatabase } from '../database.js';
import type { ImportRepository } from '../../../application/ports/out.js';

export class SqliteImportRepository implements ImportRepository {
  constructor(private readonly db: SqlDatabase) {}

  existsFingerprint(fingerprint: string): boolean {
    const row = this.db
      .prepare('SELECT 1 AS one FROM imported_transactions WHERE fingerprint = ? LIMIT 1')
      .get(fingerprint) as { one: number } | undefined;
    return row !== undefined;
  }

  listFingerprints(): string[] {
    return this.db
      .prepare('SELECT fingerprint FROM imported_transactions')
      .all()
      .map((row) => (row as { fingerprint: string }).fingerprint);
  }

  record(input: { batchId: string; fingerprint: string; transactionId: string }): void {
    this.db
      .prepare('INSERT INTO imported_transactions (id, batch_id, fingerprint, transaction_id) VALUES (?, ?, ?, ?)')
      .run(randomUUID(), input.batchId, input.fingerprint, input.transactionId);
  }
}
