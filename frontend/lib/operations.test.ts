import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_COLUMNS } from './board';
import { deriveOperations } from './operations';
import { saveBoard } from './board-api';

afterEach(() => vi.unstubAllGlobals());

it('sends only the edited entity with its original version', async () => {
  const before = structuredClone(DEFAULT_COLUMNS);
  before[0].cards[0].version = 8;
  const after = structuredClone(before);
  after[0].cards[0].title = 'Changed';
  const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ revision: 31, board: { columns: after } })));
  vi.stubGlobal('fetch', fetchMock);
  await saveBoard({ revision: 10, board: { columns: after } }, 7, { columns: before });
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe('/api/boards/7/operations');
  expect(options.method).toBe('POST');
  expect(JSON.parse(options.body)).toEqual({ operations: [{ type: 'update_card', id: 'card-1', title: 'Changed',
    details: before[0].cards[0].details, expected_version: 8 }] });
  expect(options.body).not.toContain('revision');
});

it('does not interpret shifted positions after deletion as edits to unrelated cards', () => {
  const before = structuredClone(DEFAULT_COLUMNS);
  const after = structuredClone(before);
  after[0].cards.shift();
  expect(deriveOperations(before, after)).toEqual([{ type: 'delete_card', id: 'card-1', expected_version: 0 }]);
});

it('supports a title edit and move with the same initial expected version', () => {
  const before = structuredClone(DEFAULT_COLUMNS);
  before[0].cards[0].version = 3;
  const after = structuredClone(before);
  const card = after[0].cards.shift()!;
  card.title = 'Moved';
  after[4].cards.splice(0, 0, card);
  const operations = deriveOperations(before, after);
  expect(operations).toEqual([
    { type: 'update_card', id: card.id, title: 'Moved', details: card.details, expected_version: 3 },
    { type: 'move_card', id: card.id, column_id: 'done', position: 0, expected_version: 3 },
  ]);
});

it('preserves the current conflict values for review', async () => {
  const before = structuredClone(DEFAULT_COLUMNS);
  const after = structuredClone(before);
  after[0].title = 'Rename';
  const current = { id: 'backlog', title: 'Someone else', version: 2 };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: { current } }), { status: 409 })));
  await expect(saveBoard({ revision: 0, board: { columns: after } }, 1, { columns: before }))
    .rejects.toMatchObject({ status: 409, current });
});
