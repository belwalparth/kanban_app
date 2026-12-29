import type { BoardState } from '@/lib/board-api';
import type { Operation } from '@/lib/operations';

// Browser mocks exercise operation payloads; persistence/concurrency use the real API.
export function applyMockOperations(state: BoardState, operations: Operation[]): BoardState {
  const next = structuredClone(state);
  for (const op of operations) {
    if (op.type === 'create_card') continue;
    const original = op.type === 'rename_column' ? state.board.columns.find(c => c.id === op.id)
      : state.board.columns.flatMap(c => c.cards).find(c => c.id === op.id);
    const created = operations.some(item => item.type === 'create_card' && item.id === op.id);
    if ((!original && !created) || (original?.version ?? 0) !== op.expected_version) throw new Error('Conflict');
  }
  for (const op of operations) {
    if (op.type === 'rename_column') {
      const column = next.board.columns.find(c => c.id === op.id)!;
      column.title = op.title;
      column.version = (column.version ?? 0) + 1;
    } else if (op.type === 'create_card') {
      const column = next.board.columns.find(c => c.id === op.column_id)!;
      column.cards.splice(op.position ?? column.cards.length, 0, { id: op.id, title: op.title, details: op.details, version: 0 });
    } else {
      const source = next.board.columns.find(c => c.cards.some(k => k.id === op.id))!;
      const card = source.cards.find(k => k.id === op.id)!;
      if (op.type === 'update_card') {
        card.title = op.title ?? card.title;
        card.details = op.details ?? card.details;
      } else if (op.type === 'delete_card') source.cards = source.cards.filter(k => k.id !== op.id);
      else if (op.type === 'assign') card.assignee_ids = [...new Set([...(card.assignee_ids ?? []), op.user_id])];
      else if (op.type === 'unassign') card.assignee_ids = (card.assignee_ids ?? []).filter(id => id !== op.user_id);
      else if (op.type === 'move_card') {
        source.cards = source.cards.filter(k => k.id !== op.id);
        const target = next.board.columns.find(c => c.id === op.column_id)!;
        target.cards.splice(op.position ?? target.cards.length, 0, card);
      } else throw new Error('Unsupported browser fixture operation');
      card.version = (card.version ?? 0) + 1;
    }
  }
  return { ...next, revision: next.revision + 1 };
}
