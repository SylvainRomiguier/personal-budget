/**
 * Mapping des erreurs de domaine → réponse HTTP JSON (contrat §7 des spécifications).
 * {"error": {"code": "...", "message": "..."}}
 */
import { BusinessRuleError, InvalidInputError, NotFoundError } from '../../domain/errors.js';

export interface ErrorBody {
  error: { code: string; message: string };
}

export interface MappedError {
  statusCode: number;
  code: string;
  message: string;
}

export function mapError(err: unknown): MappedError {
  if (err instanceof NotFoundError) {
    return { statusCode: 404, code: 'not_found', message: err.message };
  }
  if (err instanceof BusinessRuleError) {
    return { statusCode: 422, code: err.code, message: err.message };
  }
  if (err instanceof InvalidInputError) {
    return { statusCode: 400, code: 'validation', message: err.message };
  }
  // Erreurs de parsing Fastify (JSON malformé, etc.)
  const maybeFastify = err as { statusCode?: number; message?: string };
  if (maybeFastify && typeof maybeFastify.statusCode === 'number' && maybeFastify.statusCode >= 400 && maybeFastify.statusCode < 500) {
    return { statusCode: maybeFastify.statusCode, code: 'validation', message: maybeFastify.message ?? 'Requête invalide' };
  }
  return { statusCode: 500, code: 'internal', message: 'Erreur interne du serveur' };
}