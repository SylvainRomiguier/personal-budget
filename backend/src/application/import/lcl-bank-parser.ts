/**
 * Parser pur de l'export relevé bancaire LCL (CSV point-virgule, UTF-8 BOM,
 * décimales françaises, dates dd/mm/yyyy, lignes de solde ouverture/clôture).
 *
 * Structure d'une ligne LCL (séparateur `;`) :
 *  - ligne de solde  : [0]=date [1]=solde [2]="" [3]=référence compte  → index 3 NON vide
 *  - ligne d'opération : [0]=date [1]=montant signé [2]=libellé banque [3]="" [4]=beneficiaire ...
 *
 * Aucune IO : le texte arrive déjà lu. Lève `InvalidInputError` (→ HTTP 400) sur
 * structure inattendue, date/montant illisible ou incohérence ouverture/clôture.
 */
import { InvalidInputError } from '../../domain/errors.js';
import { parseFrenchMoney, parseFrenchDate } from './ynab4-register-parser.js';

/** Une opération du relevé, normalisée. */
export interface LclBankLine {
  date: string; // YYYY-MM-DD
  amountMins: number; // centimes signés (dépense négative)
  payee: string; // colonne 4 (description/bénéficiaire), trimé
  bankLabel: string; // colonne 2 (ex. « Virement », « Carte »), trimé
}

/** Relevé bancaire LCL entièrement normalisé + contrôle de cohérence passé. */
export interface LclBankStatement {
  accountRef: string | null; // référence compte (index 3 des lignes de solde)
  openingBalanceMins: number;
  closingBalanceMins: number;
  openingDate: string; // YYYY-MM-DD
  closingDate: string; // YYYY-MM-DD
  lines: LclBankLine[];
}

/** Ligne de solde (ouverture ou clôture) : index 3 non vide. */
interface BalanceRow {
  date: string;
  mins: number;
  ref: string;
}

function fieldError(lineNo: number, cause: unknown): InvalidInputError {
  const msg = cause instanceof Error ? cause.message : String(cause);
  return new InvalidInputError(`Relevé bancaire illisible, ligne ${lineNo} : ${msg}`);
}

/**
 * Découpe et normalise un relevé LCL. Le contrôle de cohérence
 * `clôture == ouverture + Σ montants` est appliqué ; sinon `InvalidInputError`.
 */
export function parseLclBankStatement(text: string): LclBankStatement {
  const body = text.replace(/^\uFEFF/, '');
  const rawLines = body.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (rawLines.length === 0) {
    throw new InvalidInputError('Relevé bancaire vide ou illisible');
  }

  let opening: BalanceRow | null = null;
  let closing: BalanceRow | null = null;
  const lines: LclBankLine[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const cols = rawLines[i]!.split(';');
    const lineNo = i + 1;
    let date: string;
    let amountMins: number;
    try {
      date = parseFrenchDate(cols[0] ?? '');
      amountMins = parseFrenchMoney(cols[1] ?? '');
    } catch (cause) {
      throw fieldError(lineNo, cause);
    }

    // Une ligne de solde se repère à sa 4ᵉ colonne (index 3) non vide : elle porte
    // la référence du compte. Les opérations ont cette colonne vide.
    const ref = (cols[3] ?? '').trim();
    if (ref !== '') {
      const balance: BalanceRow = { date, mins: amountMins, ref };
      if (opening === null) opening = balance;
      closing = balance; // la dernière ligne de solde l'emporte (clôture)
    } else {
      lines.push({
        date,
        amountMins,
        payee: (cols[4] ?? '').trim(),
        bankLabel: (cols[2] ?? '').trim(),
      });
    }
  }

  if (opening === null || closing === null) {
    throw new InvalidInputError('Relevé bancaire : aucune ligne de solde (ouverture/clôture) trouvée');
  }

  const sumMins = lines.reduce((acc, l) => acc + l.amountMins, 0);
  if (closing.mins !== opening.mins + sumMins) {
    throw new InvalidInputError(
      `Cohérence du relevé non vérifiée : clôture (${closing.mins}) ≠ ouverture (${opening.mins}) + Σ opérations (${sumMins})`,
    );
  }

  return {
    accountRef: opening.ref === '' ? null : opening.ref,
    openingBalanceMins: opening.mins,
    closingBalanceMins: closing.mins,
    openingDate: opening.date,
    closingDate: closing.date,
    lines,
  };
}