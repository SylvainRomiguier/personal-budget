/**
 * Tests du client API (B2) — l'en-tête Content-Type: application/json ne doit être
 * déclaré que sur les requêtes portant un corps. Sans ce garde, Fastify rejette les
 * DELETE sans corps avec « Body cannot be empty when content-type is set to
 * 'application/json' ».
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { api } from '../src/api/client.js';

describe('api client — en-tête Content-Type (B2)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn(async (_path: string, _init?: RequestInit) => {
      return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function sentHeaders(): Headers {
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    return new Headers(init.headers);
  }

  it('DELETE sans corps : aucun en-tête Content-Type (AC-B2.1)', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await api.deleteTransaction('t1');
    expect(sentHeaders().get('content-type')).toBeNull();
  });

  it('GET : aucun en-tête Content-Type (AC-B2.1)', async () => {
    await api.listTransactions();
    expect(sentHeaders().get('content-type')).toBeNull();
  });

  it('POST / PATCH / PUT : Content-Type application/json déclaré (AC-B2.1)', async () => {
    await api.createTransaction({
      account_id: 'acc1', date: '2026-01-01', amount_mins: 1000, type: 'expense',
    });
    expect(sentHeaders().get('content-type')).toBe('application/json');
    fetchMock.mockClear();
    await api.patchTransaction('t1', { note: 'x' });
    expect(sentHeaders().get('content-type')).toBe('application/json');
    fetchMock.mockClear();
    await api.setAllocations('2026-01', []);
    expect(sentHeaders().get('content-type')).toBe('application/json');
  });

  it('204 → undefined ; erreur {error} → message propagé', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.deleteTransaction('t1')).resolves.toBeUndefined();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'same_account_transfer', message: 'règle' } }), {
        status: 422,
        headers: { 'content-type': 'application/json' },
      }),
    );
    await expect(api.listAccounts()).rejects.toThrow('règle');
  });
});
