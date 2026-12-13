/**
 * Erreurs du domaine — pures, sans dépendance HTTP.
 * Le mapping vers les codes HTTP se fait dans presentation/.
 */
export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainError';
  }
}

/** Entité inconnue → HTTP 404. */
export class NotFoundError extends DomainError {
  constructor(public readonly entity: string, public readonly id: string) {
    super(`${entity} introuvable : ${id}`);
    this.name = 'NotFoundError';
  }
}

/** Règle métier violée → HTTP 422. */
export class BusinessRuleError extends DomainError {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'BusinessRuleError';
  }
}

/** Entrée invalide (format) → HTTP 400. */
export class InvalidInputError extends DomainError {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidInputError';
  }
}