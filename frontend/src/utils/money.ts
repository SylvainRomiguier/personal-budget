/**
 * Formatage monétaire et agrégats d'allocations — 100% entier (aucun flottant, NFR-01/04).
 * formatMins(1234) → "12,34 €" ; formatMins(-1234) → "-12,34 €".
 */
export function formatMins(mins: number): string {
  if (!Number.isInteger(mins)) {
    throw new TypeError(`formatMins attend un entier (reçu : ${mins})`);
  }
  const negative = mins < 0;
  const abs = Math.abs(mins);
  const whole = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, '0');
  const wholeStr = whole.toLocaleString('fr-FR');
  return `${negative ? '-' : ''}${wholeStr},${cents} €`;
}

/** formatMins avec `-` pour zéro (lisibilité de la grille, UX-B5). */
export function formatMinsDash(mins: number): string {
  if (!Number.isInteger(mins)) {
    throw new TypeError(`formatMinsDash attend un entier (reçu : ${mins})`);
  }
  return mins === 0 ? '-' : formatMins(mins);
}

/**
 * Analyse une saisie utilisateur en centimes entiers, sans flottant.
 * Accepte "12", "12,34", "12.34", "-12,34" ; rejette le reste.
 */
export function parseAmountInput(text: string): number | null {
  const m = /^(-?)(\d+)(?:[,.](\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const whole = Number.parseInt(m[2]!, 10);
  const cents = m[3] !== undefined ? Number.parseInt(m[3].padEnd(2, '0'), 10) : 0;
  const mins = whole * 100 + cents;
  return m[1] === '-' ? -mins : mins;
}

/** Allocations d'un mois : categoryId → centimes alloués (CR-1 : ex-transfer.ts). */
export type Allocations = Record<string, number>;

/** Somme des allocations d'un mois (centimes entiers). */
export function totalAllocated(allocations: Allocations): number {
  return Object.values(allocations).reduce((sum, v) => sum + v, 0);
}