/**
 * Entités du domaine — interfaces pures (aucune dépendance).
 * Les montants sont des entiers en centimes (Mins).
 */
import type { Mins, TransactionSource, TransactionType } from './value-objects/mins.js';

export interface Account {
  id: string;
  name: string;
  openingBalanceMins: Mins;
  position: number;
  /** YNAB4 : compte dans le budget (1) ou hors budget (0). Source de vérité unique (handoff §6). */
  onBudget: boolean;
  /** Référence du compte côté banque (ex. « 03000 911557J »), optionnelle — import d'un relevé bancaire. */
  bankId: string | null;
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
  /** Origine de la ligne : 'manual' (saisie) ou 'bank' (import d'un relevé). SPEC « Import relevé bancaire ». */
  source: TransactionSource;
  /** YNAB4 : transaction réglée (1) ou non (0). Le pied de page du registre dérive de ce drapeau. */
  cleared: boolean;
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