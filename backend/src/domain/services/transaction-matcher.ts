/**
 * Service domaine : moteur d'appariement relevé bancaire ↔ transactions existantes (pur).
 *
 * Critères d'appariement automatique (SPEC « Import relevé bancaire ») :
 *  - même compte (via la contribution signée de la transaction existante) ;
 *  - montant strictement égal (en centimes, contribution == montant de la ligne) ;
 *  - |Δdate| ≤ DATE_TOLERANCE_DAYS (constante codée en dur, non exposée) ;
 *  - à Nx candidats, le libellé départage ; un ex-æquo persistant → « ambiguous »
 *    (non apparié automatiquement : une ligne sera créée pour fusion manuelle).
 *
 * Aucun flottant : les montants sont des centimes entiers signés.
 */
import type { Transaction } from '../entities.js';
import { contributionToBalance, type Mins } from '../value-objects/mins.js';

/** Tolérance de date pour l'appariement automatique (jours, ±). Codée en dur (SPEC Q1). */
export const DATE_TOLERANCE_DAYS = 3;

/** Une ligne de relevé bancaire telle que vue par le moteur (type structurel minimal). */
export interface BankLineInput {
  date: string; // YYYY-MM-DD
  amountMins: Mins; // montant signé (dépense négative)
  label: string; // description/bénéficiaire — sert au départage
}

export type BankLineMatchStatus = 'matched' | 'ambiguous' | 'unmatched';

/** Décision d'appariement pour une ligne de relevé (index = position dans la liste d'entrée). */
export interface BankLineMatch {
  index: number;
  status: BankLineMatchStatus;
  transactionId?: string; // « matched » : identifiant de la transaction existante retenue
  candidateIds?: string[]; // « ambiguous » : candidats à ex-æquo (pour fusion manuelle)
}

export interface MatchSummary {
  matched: number;
  ambiguous: number;
  unmatched: number;
}

/** « YYYY-MM-DD » → horizon UTC (les dates ISO sans fusee sont en UTC selon la spec). */
function parseUtc(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

/** Écart absolu en jours entre deux dates ISO. */
function dayDiff(a: string, b: string): number {
  return Math.abs(Math.round((parseUtc(a) - parseUtc(b)) / 86_400_000));
}

/**
 * Normalisation d'un libellé (SPEC §6.3) : minuscules, ponctuation ET chiffres
 * retirés, tokens d'au moins 2 caractères conservés.
 */
function normalizeLabel(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .join(' ');
}

/**
 * Similarité 0..1 entre deux libellés : coefficient de chevauchement de tokens
 * (|intersection| / min(tailles)). 0 si l'un des libellés est vide après normalisation.
 */
export function labelSimilarity(a: string, b: string): number {
  const na = normalizeLabel(a);
  const nb = normalizeLabel(b);
  if (na === '' || nb === '') return 0;
  if (na === nb) return 1;
  const ta = new Set(na.split(' '));
  const tb = new Set(nb.split(' '));
  let inter = 0;
  for (const token of ta) if (tb.has(token)) inter += 1;
  const minSize = Math.min(ta.size, tb.size);
  return minSize === 0 ? 0 : inter / minSize;
}

/**
 * Similarité d'une ligne de relevé avec une transaction existante (SPEC §6.3) :
 * libellé de la ligne (libellé banque + description) contre `payee + note` de la
 * transaction existante.
 */
function lineVsTransaction(line: BankLineInput, t: Transaction): number {
  const txLabel = [t.payee, t.note].filter((x): x is string => typeof x === 'string' && x.trim() !== '').join(' ');
  return labelSimilarity(line.label, txLabel);
}

/**
 * Apparie chaque ligne de relevé aux transactions existantes du compte.
 * Renvoie une décision par ligne (même ordre) + un récapitulatif.
 */
export function matchBankLines(
  lines: readonly BankLineInput[],
  existing: readonly Transaction[],
  accountId: string,
): { matches: BankLineMatch[]; summary: MatchSummary } {
  const matches: BankLineMatch[] = [];
  const summary: MatchSummary = { matched: 0, ambiguous: 0, unmatched: 0 };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    // Candidats : même compte (contribution), montant strictement égal, |Δdate| ≤ tolérance.
    const candidates = existing.filter(
      (t) =>
        t.deletedAt === null &&
        contributionToBalance(t, accountId) === line.amountMins &&
        dayDiff(line.date, t.date) <= DATE_TOLERANCE_DAYS,
    );

    if (candidates.length === 0) {
      matches.push({ index: i, status: 'unmatched' });
      summary.unmatched += 1;
      continue;
    }

    if (candidates.length === 1) {
      matches.push({ index: i, status: 'matched', transactionId: candidates[0]!.id });
      summary.matched += 1;
      continue;
    }

    // Départage par libellé ; ex-æquo au meilleur score → ambigu.
    const scored = candidates
      .map((t) => ({ id: t.id, score: lineVsTransaction(line, t) }))
      .sort((a, b) => b.score - a.score);
    const topScore = scored[0]!.score;
    const tied = scored.filter((s) => s.score === topScore);

    if (tied.length === 1) {
      matches.push({ index: i, status: 'matched', transactionId: tied[0]!.id });
      summary.matched += 1;
    } else {
      matches.push({ index: i, status: 'ambiguous', candidateIds: tied.map((s) => s.id) });
      summary.ambiguous += 1;
    }
  }

  return { matches, summary };
}