/**
 * Cas d'usage — groupes d'enveloppes (UC-02) et enveloppes (UC-03).
 */
import { randomUUID } from 'node:crypto';
import type { Category, CategoryGroup } from '../../domain/entities.js';
import { InvalidInputError, NotFoundError } from '../../domain/errors.js';
import type { CategoryRepository } from '../ports/out.js';
import type { CategoryUseCases, GroupUseCases } from '../ports/in.js';

function requireName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0) throw new InvalidInputError('Le nom est requis');
  return trimmed;
}

export class GroupUseCasesImpl implements GroupUseCases {
  constructor(private readonly categories: CategoryRepository) {}

  createGroup(name: string): CategoryGroup {
    const group: CategoryGroup = {
      id: randomUUID(),
      name: requireName(name),
      position: this.nextGroupPosition(),
      deletedAt: null,
    };
    this.categories.insertGroup(group);
    return group;
  }

  renameGroup(id: string, name: string): CategoryGroup {
    const existing = this.categories.findGroupById(id);
    if (!existing) throw new NotFoundError('Groupe', id);
    this.categories.updateGroup(id, requireName(name));
    return this.categories.findGroupById(id)!;
  }

  deleteGroup(id: string): void {
    const existing = this.categories.findGroupById(id);
    if (!existing) throw new NotFoundError('Groupe', id);
    // Idempotent si déjà supprimé ; cascade soft des enveloppes (FR-07).
    this.categories.softDeleteGroup(id, new Date().toISOString());
  }

  listGroups(opts: { includeDeleted?: boolean }): CategoryGroup[] {
    return this.categories.listGroups(opts);
  }

  private nextGroupPosition(): number {
    const positions = this.categories.listGroups({ includeDeleted: true }).map((g) => g.position);
    return positions.length === 0 ? 0 : Math.max(...positions) + 1;
  }
}

export class CategoryUseCasesImpl implements CategoryUseCases {
  constructor(private readonly categories: CategoryRepository) {}

  createCategory(input: { groupId: string; name: string }): Category {
    const group = this.categories.findGroupById(input.groupId);
    if (!group || group.deletedAt !== null) throw new NotFoundError('Groupe', input.groupId);
    const category: Category = {
      id: randomUUID(),
      groupId: input.groupId,
      name: requireName(input.name),
      position: this.nextCategoryPosition(input.groupId),
      deletedAt: null,
    };
    this.categories.insertCategory(category);
    return category;
  }

  renameCategory(id: string, name: string): Category {
    const existing = this.categories.findCategoryById(id);
    if (!existing) throw new NotFoundError('Enveloppe', id);
    this.categories.updateCategory(id, requireName(name));
    return this.categories.findCategoryById(id)!;
  }

  deleteCategory(id: string): void {
    const existing = this.categories.findCategoryById(id);
    if (!existing) throw new NotFoundError('Enveloppe', id);
    // Idempotent si déjà supprimé (soft delete).
    this.categories.softDeleteCategory(id, new Date().toISOString());
  }

  listCategories(opts: { groupId?: string; includeDeleted?: boolean }): Category[] {
    return this.categories.listCategories(opts);
  }

  private nextCategoryPosition(groupId: string): number {
    const positions = this.categories
      .listCategories({ groupId, includeDeleted: true })
      .map((c) => c.position);
    return positions.length === 0 ? 0 : Math.max(...positions) + 1;
  }
}