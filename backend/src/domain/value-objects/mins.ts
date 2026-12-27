/**
 * Value object : montant en centimes entiers (FR-01).
 *
 * Convention de signe (FR-02) :
 *  - expense  : stocké négatif
 *  - income   : stocké positif
 *  - transfer : une seule ligne, montant = grandeur positive,
 *               account_id = débiteur (source), transfer_account_id = créditeur
 *
 * Aucun flottant n'est utilisé ni produit par ce module.
 */
export type Mins = number;

export type TransactionType = 'expense' | 'income' | 'transfer';

/**
 * Origine d'une transaction (SPEC « Import relevé bancaire ») :
 * 'manual' (saisie utilisateur, défaut) ou 'bank' (créée par l'import d'un relevé).
 * Pilote le badge « à catégoriser », la règle « enveloppe ⇒ réglée » et l'éligibilité à la fusion.
 */
/** 'reconciliation' : transaction d'ajustement créée par « Réconcilier le compte » (SPEC.md v3.0). */
export type TransactionSource = 'manual' | 'bank' | 'reconciliation';

export function isMins(value: unknown): value is Mins {
  return typeof value === 'number' && Number.isInteger(value);
}

/** Applique la convention de signe : la dépense devient négative. */
export function signedAmount(type: TransactionType, magnitudeMins: Mins): Mins {
  if (!isMins(magnitudeMins) || magnitudeMins <= 0) {
    throw new RangeError(`amount_mins doit être un entier positif (reçu : ${String(magnitudeMins)})`);
  }
  return type === 'expense' ? -magnitudeMins : magnitudeMins;
}

/** Contribution signée d'une transaction au solde d'un compte donné (FR-06). */
export function contributionToBalance(
  transaction: { accountId: string; transferAccountId: string | null; amountMins: Mins; type: TransactionType },
  accountId: string,
): Mins {
  if (transaction.type === 'transfer') {
    if (transaction.accountId === accountId) return -transaction.amountMins;
    if (transaction.transferAccountId === accountId) return transaction.amountMins;
    return 0;
  }
  return transaction.accountId === accountId ? transaction.amountMins : 0;
}