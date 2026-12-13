/**
 * Déplacement d'argent entre enveloppes (FR-16 / UC-08).
 * Pur : préserve le total alloué du mois (invariant testé).
 */
export type Allocations = Record<string, number>;

export function applyTransfer(
  allocations: Allocations,
  sourceCategoryId: string,
  targetCategoryId: string,
  amountMins: number,
): Allocations {
  if (sourceCategoryId === targetCategoryId) {
    throw new Error('Le déplacement doit relier deux enveloppes différentes');
  }
  if (!Number.isInteger(amountMins) || amountMins <= 0) {
    throw new Error('Le montant du déplacement doit être un entier positif');
  }
  const source = allocations[sourceCategoryId] ?? 0;
  const target = allocations[targetCategoryId] ?? 0;
  return {
    ...allocations,
    [sourceCategoryId]: source - amountMins,
    [targetCategoryId]: target + amountMins,
  };
}

export function totalAllocated(allocations: Allocations): number {
  return Object.values(allocations).reduce((sum, v) => sum + v, 0);
}