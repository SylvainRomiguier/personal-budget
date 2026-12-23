/**
 * Intégration — import d'un relevé bancaire LCL (SPEC « Import relevé bancaire »).
 * Couvre SC-2 (création + appariement), SC-3 (ré-import idempotent), SC-4 (enveloppe⇒réglée),
 * SC-6 (bank_id_mismatch), SC-1 (bank_id CRUD) et les erreurs 400/404.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createSqliteStores, type SqliteStores } from '../../src/infrastructure/sqlite/index.js';
import { createUseCases } from '../../src/container.js';
import { buildApp } from '../../src/presentation/http/app.js';

const FIXTURE = readFileSync(join(__dirname, '..', 'fixtures', 'lcl-sample.csv'), 'utf8');
const FILE_REF = '00000 000000A';

let app: FastifyInstance;
let stores: SqliteStores;

beforeEach(async () => {
  stores = createSqliteStores(':memory:');
  app = buildApp(createUseCases(stores));
  await app.ready();
});

async function json(res: Awaited<ReturnType<FastifyInstance['inject']>>) {
  return res.body ? JSON.parse(res.body) : null;
}

async function newAccount(payload: Record<string, unknown> = {}): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/accounts',
    payload: { name: 'LCL', opening_balance_mins: 672839, ...payload },
  });
  expect(res.statusCode).toBe(201);
  return (await json(res)).account.id;
}

async function newCategory(): Promise<string> {
  const group = await app.inject({ method: 'POST', url: '/api/groups', payload: { name: 'Vie courante' } });
  const groupId = (await json(group)).group.id;
  const cat = await app.inject({ method: 'POST', url: '/api/categories', payload: { group_id: groupId, name: 'Courses' } });
  return (await json(cat)).category.id;
}

function importBank(accountId: string, text: string = FIXTURE) {
  return app.inject({ method: 'POST', url: '/api/import/bank-lcl', payload: { account_id: accountId, text } });
}

describe('SC-2 — import d\'un relevé vierge : création sans enveloppe', () => {
  it('crée 9 transactions source=bank, non réglées, sans enveloppe ; rapport complet', async () => {
    const accountId = await newAccount();
    const res = await importBank(accountId);
    expect(res.statusCode).toBe(200);
    const report = await json(res);
    expect(report.account_id).toBe(accountId);
    expect(report.bank_id).toBeNull();
    expect(report.bank_id_mismatch).toBe(false);
    expect(report.file_transactions).toBe(9);
    expect(report.opening_balance_mins).toBe(672839);
    expect(report.closing_balance_mins).toBe(541267);
    expect(report.period).toEqual({ from: '2026-12-16', to: '2026-12-21' });
    expect(report.matched).toHaveLength(0);
    expect(report.ambiguous).toHaveLength(0);
    expect(report.created).toHaveLength(9);

    const txs = stores.transactions.list({ accountId });
    expect(txs).toHaveLength(9);
    expect(txs.every((t) => t.source === 'bank')).toBe(true);
    expect(txs.every((t) => t.cleared === false)).toBe(true);
    expect(txs.every((t) => t.categoryId === null)).toBe(true);
    expect(txs.every((t) => t.type === 'expense')).toBe(true); // toutes les lignes du relevé sont des dépenses
  });

  it('contourne FR-10 : dépense bancaire sans enveloppe acceptée sur compte du budget', async () => {
    // Le compte est du budget (on_budget=true par défaut) ; sans contournement (source='bank'),
    // createTransaction lèverait EXPENSE_WITHOUT_CATEGORY (422).
    const accountId = await newAccount();
    const res = await importBank(accountId);
    expect(res.statusCode).toBe(200);
    expect(stores.transactions.list({ accountId })).toHaveLength(9);
  });
});

describe('SC-2 — appariement sur existence (banque fait foi)', () => {
  it('apparie sur une transaction saisie : date ← fichier, cleared=1, payee/note non écrasés, pas de doublon', async () => {
    const accountId = await newAccount();
    const categoryId = await newCategory();

    // Transaction saisie à la main, montant -1599 (ligne 1 du relevé), date décalée d'un jour,
    // payee/note déjà renseignés → ne doivent PAS être écrasés (Q2 / Never).
    await app.inject({
      method: 'POST',
      url: '/api/transactions',
      payload: { account_id: accountId, category_id: categoryId, date: '2026-12-17', amount_mins: 1599, type: 'expense', payee: 'Payee saisi', note: 'Note saisie' },
    });
    // Transaction saisie à la main, montant -334 (ligne 2), payee/note vides → complétés par l'import.
    await app.inject({
      method: 'POST',
      url: '/api/transactions',
      payload: { account_id: accountId, category_id: categoryId, date: '2026-12-16', amount_mins: 334, type: 'expense', payee: null, note: null },
    });

    const res = await importBank(accountId);
    const report = await json(res);
    expect(report.matched).toHaveLength(2);
    expect(report.created).toHaveLength(7); // 9 lignes - 2 apparées
    expect(report.ambiguous).toHaveLength(0);

    const txs = stores.transactions.list({ accountId });
    expect(txs).toHaveLength(9); // 2 manuelles + 7 créées — aucun doublon

    const matchedA = txs.find((t) => t.payee === 'Payee saisi')!;
    expect(matchedA.source).toBe('manual');
    expect(matchedA.cleared).toBe(true); // apparié → réglée
    expect(matchedA.date).toBe('2026-12-16'); // date ← fichier (banque, Q2)
    expect(matchedA.amountMins).toBe(-1599);
    expect(matchedA.categoryId).toBe(categoryId); // garde son enveloppe
    expect(matchedA.payee).toBe('Payee saisi'); // non écrasé
    expect(matchedA.note).toBe('Note saisie'); // non écrasé

    const matchedB = txs.find((t) => t.source === 'manual' && t.payee === 'PA CB 02')!;
    expect(matchedB.cleared).toBe(true);
    expect(matchedB.payee).toBe('PA CB 02'); // complété (était vide)
    expect(matchedB.note).toBe('Carte'); // complété depuis le libellé banque
  });

  it('ex-æquo de candidats → ambigu : pas d\'appariement automatique, ligne créée + signalée', async () => {
    const accountId = await newAccount();
    const categoryId = await newCategory();
    // Deux transactions manuelles identiques (même montant/date/libellé) → ex-æquo ambigu.
    for (let i = 0; i < 2; i++) {
      await app.inject({
        method: 'POST',
        url: '/api/transactions',
        payload: { account_id: accountId, category_id: categoryId, date: '2026-12-16', amount_mins: 1599, type: 'expense', payee: 'DOUBLON', note: null },
      });
    }

    const res = await importBank(accountId);
    const report = await json(res);
    expect(report.matched).toHaveLength(0);
    expect(report.ambiguous).toHaveLength(1); // la ligne -1599 du 16/12
    expect(report.ambiguous[0].candidates).toBe(2);
    expect(report.ambiguous[0].amount_mins).toBe(-1599);
    expect(report.created).toHaveLength(9); // ligne ambiguë créée + 8 autres

    const txs = stores.transactions.list({ accountId });
    expect(txs).toHaveLength(11); // 2 manuelles + 9 créées (dont la ligne ambiguë)
  });
});

describe('SC-3 — ré-import idempotent', () => {
  it('ré-importer le même fichier ne crée aucun doublon (les lignes s\'appariant)', async () => {
    const accountId = await newAccount();
    const first = await json(await importBank(accountId));
    expect(first.created).toHaveLength(9);
    expect(stores.transactions.list({ accountId })).toHaveLength(9);

    const second = await json(await importBank(accountId));
    expect(second.created).toHaveLength(0); // aucune recréation
    expect(second.matched).toHaveLength(9); // les lignes s'appariant
    expect(stores.transactions.list({ accountId })).toHaveLength(9); // toujours 9
  });
});

describe('SC-6 — bank_id : avertissement doux, import non bloqué', () => {
  it('bank_id du compte ≠ référence du fichier → bank_id_mismatch:true, import proceed', async () => {
    const accountId = await newAccount({ bank_id: 'AUTRE 999' });
    const res = await importBank(accountId);
    expect(res.statusCode).toBe(200);
    const report = await json(res);
    expect(report.bank_id_mismatch).toBe(true);
    expect(report.bank_id).toBe('AUTRE 999');
    expect(report.created).toHaveLength(9); // l'import n'est pas bloqué
  });

  it('bank_id identique à la référence (espaces/casse ignorées) → pas d\'alerte', async () => {
    // Représentation différente de la réf du fichier (minuscules, sans espace) → normalisation égale.
    const accountId = await newAccount({ bank_id: FILE_REF.toLowerCase().replace(/\s+/g, '') });
    const report = await json(await importBank(accountId));
    expect(report.bank_id_mismatch).toBe(false);
    expect(report.created).toHaveLength(9);
  });
});

describe('SC-4 — règle « enveloppe ⇒ réglée » (source=bank uniquement)', () => {
  it('attribuer une enveloppe à une ligne bank non réglée la passe cleared=1', async () => {
    const accountId = await newAccount();
    await importBank(accountId);
    const categoryId = await newCategory();
    const bankTx = stores.transactions.list({ accountId }).find((t) => t.source === 'bank')!;
    expect(bankTx.cleared).toBe(false);

    const res = await app.inject({ method: 'PATCH', url: `/api/transactions/${bankTx.id}`, payload: { category_id: categoryId } });
    expect(res.statusCode).toBe(200);
    expect((await json(res)).transaction.cleared).toBe(true);
    expect(stores.transactions.list({ accountId }).find((t) => t.id === bankTx.id)!.cleared).toBe(true);
  });

  it('une ligne source=manual n\'est PAS auto-réglée par cette règle', async () => {
    const accountId = await newAccount();
    const categoryId = await newCategory();
    // Revenu manuel sans enveloppe (FR-11 : le revenu n'exige pas d'enveloppe), non réglé.
    const created = await app.inject({
      method: 'POST',
      url: '/api/transactions',
      payload: { account_id: accountId, date: '2026-12-16', amount_mins: 10000, type: 'income', payee: null, note: null },
    });
    const manualId = (await json(created)).transaction.id;
    expect((await json(created)).transaction.cleared).toBe(false);

    const res = await app.inject({ method: 'PATCH', url: `/api/transactions/${manualId}`, payload: { category_id: categoryId } });
    expect(res.statusCode).toBe(200);
    expect((await json(res)).transaction.cleared).toBe(false); // règle réservée aux source='bank'
  });
});

describe('SC-1 — bank_id CRUD (comptes)', () => {
  it('POST/PATCH/GET conservent bank_id', async () => {
    const created = await app.inject({ method: 'POST', url: '/api/accounts', payload: { name: 'LCL', bank_id: FILE_REF } });
    const accountId = (await json(created)).account.id;
    expect((await json(created)).account.bank_id).toBe(FILE_REF);

    const listed = await json(await app.inject({ method: 'GET', url: '/api/accounts' }));
    expect(listed.accounts.find((a: { id: string }) => a.id === accountId).bank_id).toBe(FILE_REF);

    const patched = await app.inject({ method: 'PATCH', url: `/api/accounts/${accountId}`, payload: { bank_id: 'NOUVELLE 123' } });
    expect((await json(patched)).account.bank_id).toBe('NOUVELLE 123');
  });
});

describe('Erreurs d\'import', () => {
  it('CSV incohérent (clôture ≠ ouverture + Σ) → 400', async () => {
    const accountId = await newAccount();
    const bad = FIXTURE.replace('5412,67', '9999,99');
    const res = await importBank(accountId, bad);
    expect(res.statusCode).toBe(400);
    expect((await json(res)).error.code).toBe('validation');
  });

  it('text manquant → 400', async () => {
    const accountId = await newAccount();
    const res = await app.inject({ method: 'POST', url: '/api/import/bank-lcl', payload: { account_id: accountId } });
    expect(res.statusCode).toBe(400);
  });

  it('account_id manquant → 400', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/import/bank-lcl', payload: { text: FIXTURE } });
    expect(res.statusCode).toBe(400);
  });

  it('compte inconnu → 404', async () => {
    const res = await importBank('compte-inexistant');
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /api/transactions/merge — fusion manuelle (T5)', () => {
  it('fusion valide : keep garde son enveloppe, date/montant ← banque, cleared=1, payee conservé, note complétée, merge soft-deleté', async () => {
    const accountId = await newAccount();
    const categoryId = await newCategory();
    // Transaction saisie à la main (keep) : -500 (absent du relevé), payee renseigné, note vide.
    const keepRes = await app.inject({
      method: 'POST',
      url: '/api/transactions',
      payload: { account_id: accountId, category_id: categoryId, date: '2026-12-18', amount_mins: 500, type: 'expense', payee: 'Payee manuel', note: null },
    });
    const keepId = (await json(keepRes)).transaction.id;
    // Import → 9 lignes bank (la -500 manuelle ne matche aucune ligne, elle est conservée).
    await importBank(accountId);
    const bankTx = stores.transactions.list({ accountId }).find((t) => t.source === 'bank' && t.amountMins === -1599)!;

    const res = await app.inject({ method: 'POST', url: '/api/transactions/merge', payload: { keep_id: keepId, merge_id: bankTx.id } });
    expect(res.statusCode).toBe(200);
    const merged = (await json(res)).transaction;
    expect(merged.id).toBe(keepId);
    expect(merged.cleared).toBe(true); // fusion → réglée
    expect(merged.date).toBe('2026-12-16'); // date ← fichier (banque, Q2)
    expect(merged.amount_mins).toBe(-1599); // montant ← fichier (banque, Q2)
    expect(merged.category_id).toBe(categoryId); // keep garde son enveloppe
    expect(merged.payee).toBe('Payee manuel'); // payee saisie non écrasé
    expect(merged.note).toBe('Virement'); // note vide complétée depuis la banque

    // La ligne bank fusionnée est soft-deletée (exclue de la liste active) : manuelle + 8 bank.
    expect(stores.transactions.list({ accountId })).toHaveLength(9);
  });

  it('rejets 422 : deux manual, deux bank, comptes différents', async () => {
    const accountId = await newAccount();
    const otherId = await newAccount({ name: 'Autre' });
    const categoryId = await newCategory();
    await importBank(accountId);
    await importBank(otherId);

    const manualId = async (account: string) => {
      const res = await app.inject({ method: 'POST', url: '/api/transactions', payload: { account_id: account, category_id: categoryId, date: '2026-12-18', amount_mins: 500, type: 'expense', payee: 'P', note: null } });
      return (await json(res)).transaction.id;
    };
    const banks = (account: string) => stores.transactions.list({ accountId: account }).filter((t) => t.source === 'bank');
    const merge = (payload: { keep_id: string; merge_id: string }) => app.inject({ method: 'POST', url: '/api/transactions/merge', payload });

    const m1 = await manualId(accountId);
    const m2 = await manualId(accountId);
    expect((await merge({ keep_id: m1, merge_id: m2 })).statusCode).toBe(422); // deux manual

    const [b1, b2] = banks(accountId);
    expect((await merge({ keep_id: b1.id, merge_id: b2.id })).statusCode).toBe(422); // deux bank

    expect((await merge({ keep_id: m1, merge_id: banks(otherId)[0].id })).statusCode).toBe(422); // comptes différents
  });

  it('rejets 404 : identifiant inconnu ou transaction supprimée', async () => {
    const accountId = await newAccount();
    await importBank(accountId);
    const bankId = stores.transactions.list({ accountId }).find((t) => t.source === 'bank')!.id;
    const merge = (payload: { keep_id: string; merge_id: string }) => app.inject({ method: 'POST', url: '/api/transactions/merge', payload });

    expect((await merge({ keep_id: 'inconnu', merge_id: bankId })).statusCode).toBe(404); // keep inconnu
    expect((await merge({ keep_id: bankId, merge_id: 'inconnu' })).statusCode).toBe(404); // merge inconnu

    await app.inject({ method: 'DELETE', url: `/api/transactions/${bankId}` });
    expect((await merge({ keep_id: bankId, merge_id: bankId })).statusCode).toBe(404); // supprimée
  });
});