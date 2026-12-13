/**
 * Infrastructure SQLite — connexion + migrations.
 * Seul fichier du projet autorisé à importer better-sqlite3 (enveloppe hexagonale).
 */
import Database from 'better-sqlite3';
import { MIGRATIONS } from './migrations.js';

export type SqlDatabase = Database.Database;

export function openDatabase(path: string): SqlDatabase {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

/** Applique les migrations en attente (idempotent, versionné via PRAGMA user_version). */
export function migrate(db: SqlDatabase): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let i = current; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[i]!);
      db.pragma(`user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}