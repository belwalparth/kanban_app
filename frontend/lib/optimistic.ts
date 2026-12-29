import type { Column } from './board';
import type { Operation } from './operations';

// Overlay pending edits on the newest confirmed snapshot. Versions remain server-owned.
export function optimisticColumns(columns: Column[], operations: Operation[]): Column[] {
  const next = columns.map(column => ({ ...column, cards: column.cards.map(card => ({ ...card, assignee_ids: [...(card.assignee_ids ?? [])] })) }));
  for (const op of operations) {
    if (op.type === 'rename_column') {
      const column = next.find(item => item.id === op.id); if (column) column.title = op.title;
      continue;
    }
    const source = next.find(column => column.cards.some(card => card.id === op.id));
    const card = source?.cards.find(item => item.id === op.id);
    if (op.type === 'create_card') {
      if (!card) next.find(column => column.id === op.column_id)?.cards.splice(op.position ?? Infinity, 0, { id: op.id, title: op.title, details: op.details, version: 0, assignee_ids: [] });
    } else if (card && source) {
      if (op.type === 'update_card') { card.title = op.title ?? card.title; card.details = op.details ?? card.details; }
      if (op.type === 'assign') card.assignee_ids = [...new Set([...card.assignee_ids, op.user_id])];
      if (op.type === 'unassign') card.assignee_ids = card.assignee_ids.filter(id => id !== op.user_id);
      if (op.type === 'delete_card') source.cards = source.cards.filter(item => item.id !== op.id);
      if (op.type === 'move_card') {
        source.cards = source.cards.filter(item => item.id !== op.id);
        next.find(column => column.id === op.column_id)?.cards.splice(op.position ?? Infinity, 0, card);
      }
    }
  }
  return next;
}
