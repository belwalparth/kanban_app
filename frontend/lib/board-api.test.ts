import { afterEach, expect, it, vi } from 'vitest';
import { applyOperations, BoardApiError, loadBoard } from './board-api';
import { sendChat } from './chat-api';
import { getHistory } from './history-api';
import { createInvitation } from './sharing-api';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['board read', () => loadBoard(1)],
  ['card write', () => applyOperations(1, [{ type: 'delete_card', id: 'card', expected_version: 0 }])],
  ['sharing', () => createInvitation(1, 'invited@example.test')],
  ['history', () => getHistory(1)],
  ['assistant', () => sendChat(0, 'Help', [], 1)],
] as const)('preserves the server permission reason and retry guidance for %s', async (_name, request) => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({ detail: 'Viewers have read-only access' }, { status: 403, headers: { 'Retry-After': '15' } }));
  vi.stubGlobal('fetch', fetcher);
  await expect(request()).rejects.toMatchObject({ status: 403, reason: 'Viewers have read-only access', retryAfter: '15' });
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('preserves reviewed current values in a conflicting card save', async () => {
  const current = { id: 'card', title: 'Another person’s edit', version: 4 };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: { message: 'Card changed', current } }, { status: 409 })));
  await expect(applyOperations(1, [{ type: 'update_card', id: 'card', title: 'Draft', expected_version: 3 }])).rejects.toMatchObject({ status: 409, current, reason: 'Card changed' });
});

it('handles an upstream non-JSON error as an API failure', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<h1>Gateway unavailable</h1>', { status: 502 })));
  await expect(createInvitation(1, 'invited@example.test')).rejects.toBeInstanceOf(BoardApiError);
});
