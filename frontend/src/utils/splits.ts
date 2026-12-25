/**
 * Constantes du mode éclat (« Split (multiple categories)… », SPEC.md v2.0 §6.2).
 * Module pur : PAS d'export depuis un <script setup> (interdit par Vue 3).
 */

/** Valeur sentinelle du dropdown enveloppe : bascule la saisie en mode éclat. */
export const SPLIT_OPTION_ID = '__split__';

/** Libellé de l'option sentinelle (workflow YNAB4). */
export const SPLIT_OPTION_LABEL = 'Split (multiple categories)…';

/**
 * Forme d'édition d'une sous-ligne d'éclat (« Split (multiple categories)… »).
 * Type pur : PAS d'export depuis un .vue (règle projet).
 */
export interface SplitLineDraft {
  payee: string;
  categoryId: string;
  transferAccountId: string;
  /** Montant saisi : grandeur POSITIVE (le backend applique le signe, FR-02). */
  amountText: string;
}