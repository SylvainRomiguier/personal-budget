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
  /**
   * SPEC.md v3.0 : drapeau « cadenas » persisté — posé par la réconciliation sur les
   * transactions réglées. Indicatif uniquement : ne bloque aucune opération.
   */
  reconciled: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Sous-lignes d'un éclat, chargées par les cas d'usage (absentes sinon) ; la
   * persistance vit dans `transaction_splits` (migration v8). Invariant : si des
   * sous-lignes existent, `categoryId` de la parente est NULL — les agrégations
   * budget utilisent les sous-lignes (SPEC.md v2.0 §6.1).
   */
  splits?: SplitLine[];
}

/**
 * Sous-ligne d'un éclat (« Split (multiple categories)… », SPEC.md v2.0 §6.1).
 * (compte de transfert OU bénéficiaire) + enveloppe + montant signé (même convention
 * que la parente, FR-02). Σ des `amountMins` == `amountMins` de la parente (R1).
 */
export interface SplitLine {
  id: string;
  transactionId: string;
  position: number;
  categoryId: string | null;
  transferAccountId: string | null;
  payee: string | null;
  amountMins: Mins; // signé selon FR-02
}

export interface Allocation {
  id: string;
  categoryId: string;
  month: string; // YYYY-MM
  allocatedMins: Mins;
}