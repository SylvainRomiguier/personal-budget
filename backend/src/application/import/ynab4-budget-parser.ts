/**
 * Parser pur de l'export Budget YNAB4 (CSV tabulé, mois français « mars 2016 »,
 * montants français). Aucune IO : le texte arrive déjà lu.
 * Colonnes : Month, Category (« Groupe:Enveloppe »), Master Category, Budgeted.
 */
import { parseFrenchMoney, parseFrenchMonth, splitCsvLine } from './ynab4-register-parser.js';

export interface BudgetRow {
  month: string; // YYYY-MM
  category: string; // enveloppe (« Groupe:Enveloppe », comme la colonne Category du registre)
  masterCategory: string; // groupe YNAB4
  budgetedMins: number; // montant budgété, centimes entiers (signé : YNAB4 peut être négatif)
  balanceMins: number; // colonne « Category Balance » de YNAB4 (snapshot, centimes signés)
}

export function parseBudget(text: string): BudgetRow[] {
  const body = text.replace(/^\uFEFF/, '');
  const lines = body.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (lines.length === 0) return [];
  const header = splitCsvLine(lines[0]!);
  const col = (name: string): number => {
    const i = header.indexOf(name);
    if (i === -1) throw new Error(`Colonne attendue absente : « ${name} »`);
    return i;
  };
  const cMonth = col('Month');
  const cCategory = col('Category');
  const cMaster = col('Master Category');
  const cBudgeted = col('Budgeted');
  // Colonne optionnelle : les exports sans « Category Balance » retombent sur 0.
  const cBalance = header.indexOf('Category Balance');

  return lines.slice(1).map((line) => {
    const f = splitCsvLine(line);
    return {
      month: parseFrenchMonth(f[cMonth] ?? ''),
      category: (f[cCategory] ?? '').trim(),
      masterCategory: (f[cMaster] ?? '').trim(),
      budgetedMins: parseFrenchMoney(f[cBudgeted] ?? ''),
      balanceMins: cBalance === -1 ? 0 : parseFrenchMoney(f[cBalance] ?? ''),
    };
  });
}