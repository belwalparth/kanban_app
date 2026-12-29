import { expect, it } from 'vitest';
import { optimisticColumns } from './optimistic';
import { DEFAULT_COLUMNS } from './board';

it('overlays a pending move on newer unrelated data without changing server versions or input', () => {
  const source = structuredClone(DEFAULT_COLUMNS);
  source[0].cards[0].version = 4;
  const moved = optimisticColumns(source, [{ type: 'move_card', id: 'card-1', column_id: 'done', position: 0, expected_version: 4 }]);
  expect(moved[4].cards.map(card => card.id)).toEqual(['card-1','card-6']);
  expect(moved[4].cards[0].version).toBe(4);
  expect(source[0].cards.map(card => card.id)).toEqual(['card-1','card-2']);
});

it('does not duplicate a pending creation already visible in a confirmed snapshot', () => {
  const source = structuredClone(DEFAULT_COLUMNS);
  const next = optimisticColumns(source, [{ type: 'create_card', id: 'card-1', column_id: 'backlog', title: 'Duplicate', details: '' }]);
  expect(next.flatMap(column => column.cards)).toHaveLength(6);
  expect(next[0].cards[0].title).toBe('Draft onboarding');
});
