/**
 * Entités du domaine — interfaces pures (aucune dépendance).
 * Les montants sont des entiers en centimes (Mins).
 */
import type { Mins, TransactionType } from './value-objects/mins.js';

export interface Account {
  id: string;
  name: string;
  openingBalanceMins: Mins;
  position: number;
  closedAt: string | null;
}

export interface CategoryGroup {
  id: string;
  name: string;
  position: number;
  deletedAt: string | null;
}

export interface Category {
  id: string;
  groupId: string;
  name: string;
  position: number;
  deletedAt: string | null;
}

export interface Transaction {
  id: string;
  accountId: string;
  categoryId: string | null;
  transferAccountId: string | null;
  date: string; // YYYY-MM-DD
  amountMins: Mins; // signé selon FR-02
  type: TransactionType;
  note: string | null;
  payee: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Allocation {
  id: string;
  categoryId: string;
  month: string; // YYYY-MM
  allocatedMins: Mins;
}