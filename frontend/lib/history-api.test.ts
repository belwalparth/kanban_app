import { afterEach, expect, it, vi } from 'vitest';
import { changeHistory, getHistory, getDeletedCards } from './history-api';

afterEach(() => vi.unstubAllGlobals());
it('encodes card IDs and pagination cursors without changing their values', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ items: [], next_cursor: null })));
  vi.stubGlobal('fetch', fetchMock);
  await getHistory(4, 'a/b ?#', 42);
  const query = new URL(fetchMock.mock.calls[0][0], 'http://testserver').searchParams;
  expect(query.get('card_id')).toBe('a/b ?#');
  expect(query.get('before')).toBe('42');
  expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'same-origin', cache: 'no-store' });
});
it('sends the exact action incarnation so uncertain retries cannot undo another step', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ revision: 9, board: { columns: [] } })));
  vi.stubGlobal('fetch', fetchMock);
  await changeHistory(4, 'undo', 'a'.repeat(32));
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/boards/4/undo');
  expect(options.method).toBe('POST');
  expect(JSON.parse(options.body)).toEqual({ group_id: 'a'.repeat(32) });
});
it('retains conflict reasons/current values and encodes deleted-card cursors', async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ items: [], next_cursor: null })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ detail: { message: 'This card changed', current: { title: 'Current' } } }), { status: 409 }));
  vi.stubGlobal('fetch', fetchMock);
  await getDeletedCards(4, { deleted_at: 123, id: 'a/b ?#' });
  const query = new URL(fetchMock.mock.calls[0][0], 'http://testserver').searchParams;
  expect(query.get('before_time')).toBe('123'); expect(query.get('before_id')).toBe('a/b ?#');
  await expect(changeHistory(4, 'redo', 'b'.repeat(32))).rejects.toMatchObject({ status: 409, reason: 'This card changed', current: { title: 'Current' } });
});
