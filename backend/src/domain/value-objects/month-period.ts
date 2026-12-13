/**
 * Value object : période budgétaire = mois civil (YYYY-MM).
 * pur — aucune dépendance externe.
 */
import { InvalidInputError } from '../errors.js';

export class InvalidMonthError extends InvalidInputError {
  constructor(public readonly month: string) {
    super(`Mois invalide : « ${month} » (format attendu YYYY-MM)`);
    this.name = 'InvalidMonthError';
  }
}

const MONTH_RE = /^(\d{4})-(\d{2})$/;

export class MonthPeriod {
  private constructor(public readonly key: string) {}

  static parse(key: string): MonthPeriod {
    const m = MONTH_RE.exec(key);
    if (!m) throw new InvalidMonthError(key);
    const month = Number(m[2]);
    if (month < 1 || month > 12) throw new InvalidMonthError(key);
    return new MonthPeriod(key);
  }

  static fromDate(date: string): MonthPeriod {
    return MonthPeriod.parse(date.slice(0, 7));
  }

  get year(): number {
    return Number(this.key.slice(0, 4));
  }

  get month(): number {
    return Number(this.key.slice(5, 7));
  }

  firstDay(): string {
    return `${this.key}-01`;
  }

  /** Dernier jour du mois civil (géré correctement pour février bissextile). */
  lastDay(): string {
    const day = new Date(Date.UTC(this.year, this.month, 0)).getUTCDate();
    return `${this.key}-${String(day).padStart(2, '0')}`;
  }

  /** La date ISO (YYYY-MM-DD) appartient-elle à ce mois ? (bornes inclusives) */
  contains(date: string): boolean {
    return date >= this.firstDay() && date <= this.lastDay();
  }

  equals(other: MonthPeriod): boolean {
    return this.key === other.key;
  }

  toString(): string {
    return this.key;
  }
}