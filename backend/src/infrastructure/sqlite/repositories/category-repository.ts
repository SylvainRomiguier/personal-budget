/**
 * Repository SQLite — groupes d'enveloppes + enveloppes (UC-02, UC-03).
 */
import type { SqlDatabase } from '../database.js';
import type { Category, CategoryGroup } from '../../../domain/entities.js';
import type { CategoryRepository } from '../../../application/ports/out.js';

interface GroupRow {
  id: string;
  name: string;
  position: number;
  deleted_at: string | null;
}

interface CategoryRow {
  id: string;
  group_id: string;
  name: string;
  position: number;
  deleted_at: string | null;
}

function toGroup(row: GroupRow): CategoryGroup {
  return { id: row.id, name: row.name, position: row.position, deletedAt: row.deleted_at };
}

function toCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    groupId: row.group_id,
    name: row.name,
    position: row.position,
    deletedAt: row.deleted_at,
  };
}

export class SqliteCategoryRepository implements CategoryRepository {
  constructor(private readonly db: SqlDatabase) {}

  insertGroup(group: CategoryGroup): void {
    this.db
      .prepare('INSERT INTO category_groups (id, name, position, deleted_at) VALUES (?, ?, ?, ?)')
      .run(group.id, group.name, group.position, group.deletedAt);
  }

  updateGroup(id: string, name: string): void {
    const result = this.db.prepare('UPDATE category_groups SET name = ? WHERE id = ?').run(name, id);
    if (result.changes === 0) throw new Error(`category_groups not found: ${id}`);
  }

  softDeleteGroup(id: string, deletedAt: string): void {
    const tx = this.db.transaction(() => {
      this.db.prepare('UPDATE category_groups SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(deletedAt, id);
      // Cascade soft des enveloppes du groupe (FR-07).
      this.db
        .prepare('UPDATE categories SET deleted_at = ? WHERE group_id = ? AND deleted_at IS NULL')
        .run(deletedAt, id);
    });
    tx();
  }

  listGroups(opts: { includeDeleted?: boolean }): CategoryGroup[] {
    const sql = opts.includeDeleted
      ? 'SELECT * FROM category_groups ORDER BY position, id'
      : 'SELECT * FROM category_groups WHERE deleted_at IS NULL ORDER BY position, id';
    return (this.db.prepare(sql).all() as GroupRow[]).map(toGroup);
  }

  findGroupById(id: string): CategoryGroup | null {
    const row = this.db.prepare('SELECT * FROM category_groups WHERE id = ?').get(id) as GroupRow | undefined;
    return row ? toGroup(row) : null;
  }

  insertCategory(category: Category): void {
    this.db
      .prepare('INSERT INTO categories (id, group_id, name, position, deleted_at) VALUES (?, ?, ?, ?, ?)')
      .run(category.id, category.groupId, category.name, category.position, category.deletedAt);
  }

  updateCategory(id: string, name: string): void {
    const result = this.db.prepare('UPDATE categories SET name = ? WHERE id = ?').run(name, id);
    if (result.changes === 0) throw new Error(`categories not found: ${id}`);
  }

  softDeleteCategory(id: string, deletedAt: string): void {
    this.db.prepare('UPDATE categories SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(deletedAt, id);
  }

  listCategories(opts: { groupId?: string; includeDeleted?: boolean }): Category[] {
    const where: string[] = [];
    const params: unknown[] = [];
    if (opts.groupId !== undefined) {
      where.push('group_id = ?');
      params.push(opts.groupId);
    }
    if (!opts.includeDeleted) where.push('deleted_at IS NULL');
    const sql = `SELECT * FROM categories ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY position, id`;
    return (this.db.prepare(sql).all(...params) as CategoryRow[]).map(toCategory);
  }

  findCategoryById(id: string): Category | null {
    const row = this.db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as CategoryRow | undefined;
    return row ? toCategory(row) : null;
  }
}