/**
 * Validation des payloads API — schémas Zod (FR : 400 sur payload invalide).
 */
import { z } from 'zod';
import { InvalidInputError } from '../../domain/errors.js';

export class ZodValidationError extends InvalidInputError {
  constructor(public readonly field: string, message: string) {
    super(message);
    this.name = 'ZodValidationError';
  }
}

export const createAccountSchema = z.object({
  name: z.string().trim().min(1, 'Le nom du compte est requis'),
  opening_balance_mins: z.number().int().optional(),
  bank_id: z.string().nullish(),
});

export const patchAccountSchema = z.object({
  name: z.string().trim().min(1).optional(),
  opening_balance_mins: z.number().int().optional(),
  on_budget: z.boolean().optional(),
  bank_id: z.string().nullish(),
});

export const patchNameSchema = z.object({
  name: z.string().trim().min(1, 'Le nom est requis'),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, 'Le nom du groupe est requis'),
});

export const createCategorySchema = z.object({
  group_id: z.string().min(1),
  name: z.string().trim().min(1, 'Le nom de l\'enveloppe est requis'),
});

export const transactionTypeSchema = z.enum(['expense', 'income', 'transfer']);

/** Sous-ligne d'éclat (« Split (multiple categories)… », SPEC.md v2.0 §6.1) : montants en grandeurs positives. */
export const splitLineSchema = z.object({
  category_id: z.string().nullish(),
  transfer_account_id: z.string().nullish(),
  payee: z.string().nullish(),
  amount_mins: z.number().int().positive('amount_mins d\'une sous-ligne doit être un entier positif'),
});

export const createTransactionSchema = z.object({
  account_id: z.string().min(1),
  category_id: z.string().min(1).nullish(),
  transfer_account_id: z.string().min(1).nullish(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide (YYYY-MM-DD attendu)'),
  amount_mins: z.number().int().positive('amount_mins doit être un entier positif'),
  type: transactionTypeSchema,
  note: z.string().nullish(),
  payee: z.string().nullish(),
  splits: z.array(splitLineSchema).optional(),
});

export const patchTransactionSchema = createTransactionSchema.partial().extend({
  cleared: z.boolean().optional(),
});

/** Corps de POST /api/import/bank-lcl : { account_id, text } (relevé bancaire LCL). */
export const importBankLclSchema = z.object({
  account_id: z.string().trim().min(1, 'account_id est requis'),
  text: z.string().min(1, 'Champ « text » requis (contenu du relevé bancaire)'),
});

/** Corps de POST /api/accounts/:id/reconcile (SPEC.md v3.0 §6.1). */
export const reconcileSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide (YYYY-MM-DD attendu)'),
  balance_mins: z.number().int('balance_mins doit être un entier signé'),
});

/** Corps de POST /api/transactions/merge : { keep_id, merge_id } (fusion manuelle). */
export const mergeTransactionsSchema = z.object({
  keep_id: z.string().trim().min(1, 'keep_id est requis'),
  merge_id: z.string().trim().min(1, 'merge_id est requis'),
});

export const allocationsSchema = z.object({
  allocations: z.array(
    z.object({
      category_id: z.string().min(1),
      allocated_mins: z.number().int(),
    }),
  ),
});

export type CreateTransactionBody = z.infer<typeof createTransactionSchema>;
export type PatchTransactionBody = z.infer<typeof patchTransactionSchema>;
export type AllocationsBody = z.infer<typeof allocationsSchema>;

/** Parse un corps JSON avec un schéma Zod ; ZodError → InvalidInputError (→ 400). */
export function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const first = result.error.issues[0];
    throw new ZodValidationError(first?.path.join('.') ?? '', first?.message ?? 'Payload invalide');
  }
  return result.data;
}