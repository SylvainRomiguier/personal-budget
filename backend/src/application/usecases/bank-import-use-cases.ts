/**
 * Cas d'usage — import d'un relevé bancaire LCL (SPEC « Import relevé bancaire »).
 *
 * Déroulé (SPEC §6.3–§6.5, §8) :
 *  1. parsing (parser pur) — CSV illisible/incohérent → InvalidInputError (400) ;
 *  2. validation douce du bank_id (§6.4) : comparaison normalisée (espaces/casse
 *     ignorées) de la référence du fichier ; un désaccord n'est qu'un drapeau, l'import proceed ;
 *  3. appariement contre l'instantané PRÉ-import (montant + date + libellé) :
 *     - matched → mise à jour de la transaction existante (date ← fichier, cleared=1,
 *       complétion des payee/note vides sans écraser le saisie utilisateur) ;
 *     - unmatched / ambiguous → création d'une transaction source='bank' (pas d'enveloppe,
 *       non réglée ; FR-10 volontairement contournée via source='bank').
 *  4. atomicité : tout l'import s'exécute dans une transaction SQLite unique (tout ou rien).
 *
 * Idempotence (SC-3) : ré-importer le même fichier ne crée pas de doublon — les lignes
 * déjà présentes s'appariant alors (montant+date) au lieu d'être recréées.
 */
import { InvalidInputError, NotFoundError } from '../../domain/errors.js';
import { matchBankLines, type BankLineInput } from '../../domain/services/transaction-matcher.js';
import type { AccountRepository } from '../ports/out.js';
import type { BankImportReport, BankImportUseCases, TransactionUseCases, UpdateTransactionInput } from '../ports/in.js';
import { parseLclBankStatement } from '../import/lcl-bank-parser.js';

/** Normalisation pour la comparaison bank_id (§6.4) : espaces et casse ignorées. */
function normalizeBankRef(value: string | null): string {
  return (value ?? '').toLowerCase().replace(/\s+/g, '');
}

export class BankImportUseCasesImpl implements BankImportUseCases {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly transactions: TransactionUseCases,
    private readonly runInTransaction: <T>(fn: () => T) => T,
  ) {}

  importBankLcl(input: { accountId: string; text: string }): BankImportReport {
    const accountId = (input.accountId ?? '').trim();
    if (accountId === '') throw new InvalidInputError('account_id est requis');
    const account = this.accounts.findById(accountId);
    if (account === null) throw new NotFoundError('Compte', accountId);
    const text = input.text ?? '';
    if (text.trim() === '') throw new InvalidInputError('Champ « text » requis (contenu du relevé bancaire)');

    return this.runInTransaction((): BankImportReport => {
      const statement = parseLclBankStatement(text); // InvalidInputError → 400

      // §6.4 — validation douce du bank_id : alerter sans bloquer. Pas d'alerte si vide.
      const bankIdMismatch =
        account.bankId !== null &&
        account.bankId.trim() !== '' &&
        normalizeBankRef(account.bankId) !== normalizeBankRef(statement.accountRef);

      // Instantané PRÉ-import : base d'appariement (transactions non supprimées du compte).
      const existing = this.transactions.listTransactions({ accountId });
      const byId = new Map(existing.map((t) => [t.id, t]));

      // Lignes du relevé → entrée du moteur (§6.3 : libellé = libellé banque + description).
      const lines: BankLineInput[] = statement.lines.map((l) => ({
        date: l.date,
        amountMins: l.amountMins,
        label: `${l.bankLabel} ${l.payee}`.trim(),
      }));

      const { matches } = matchBankLines(lines, existing, accountId);

      const matched: BankImportReport['matched'] = [];
      const created: BankImportReport['created'] = [];
      const ambiguous: BankImportReport['ambiguous'] = [];

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const parsed = statement.lines[i]!;
        const decision = matches[i]!;

        if (decision.status === 'matched') {
          // §6.3 / Q2 : date + montant ← fichier (la banque fait foi ; le montant étant
          // condition stricte d'appariement, son écrasement est un no-op) ; on complète les
          // champs vides (payee, note) sans écraser une valeur déjà saisie ; cleared=1.
          const current = byId.get(decision.transactionId!);
          if (current === undefined) continue; // défensif : ne devrait pas survenir
          const patch: UpdateTransactionInput = { date: line.date, cleared: true };
          const enriched: string[] = [];
          if ((current.payee ?? '') === '' && parsed.payee !== '') {
            patch.payee = parsed.payee;
            enriched.push('payee');
          }
          if ((current.note ?? '') === '' && parsed.bankLabel !== '') {
            patch.note = parsed.bankLabel;
            enriched.push('note');
          }
          const updated = this.transactions.updateTransaction(decision.transactionId!, patch);
          matched.push({
            transaction_id: updated.id,
            date: updated.date,
            amount_mins: line.amountMins,
            enriched,
          });
          continue;
        }

        // unmatched | ambiguous (§6.3) : création d'une transaction source='bank', sans
        // enveloppe, non réglée. FR-10 (expense_without_category) est volontairement contournée.
        const type = line.amountMins < 0 ? ('expense' as const) : ('income' as const);
        const tx = this.transactions.createTransaction({
          accountId,
          categoryId: null,
          date: line.date,
          amountMins: Math.abs(line.amountMins),
          type,
          note: parsed.bankLabel === '' ? null : parsed.bankLabel,
          payee: parsed.payee === '' ? null : parsed.payee,
          cleared: false,
          source: 'bank',
        });
        created.push({
          transaction_id: tx.id,
          date: tx.date,
          amount_mins: line.amountMins,
          payee: tx.payee,
        });
        if (decision.status === 'ambiguous') {
          ambiguous.push({
            date: line.date,
            amount_mins: line.amountMins,
            candidates: decision.candidateIds?.length ?? 0,
          });
        }
      }

      // Période dérivée des lignes (première/dernière date) ; repli sur les dates de solde.
      const dates = statement.lines.map((l) => l.date).sort();
      const period =
        dates.length > 0
          ? { from: dates[0]!, to: dates[dates.length - 1]! }
          : { from: statement.openingDate, to: statement.closingDate };

      return {
        account_id: accountId,
        bank_id: account.bankId,
        bank_id_mismatch: bankIdMismatch,
        period,
        opening_balance_mins: statement.openingBalanceMins,
        closing_balance_mins: statement.closingBalanceMins,
        file_transactions: statement.lines.length,
        matched,
        created,
        ambiguous,
      };
    });
  }
}