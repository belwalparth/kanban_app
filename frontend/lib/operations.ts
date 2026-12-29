import type { Column } from './board';

type CardVersion = { id: string; expected_version: number };
export type Operation =
  | { type: 'create_card'; id: string; column_id: string; title: string; details: string; position?: number }
  | (CardVersion & { type: 'update_card'; title?: string; details?: string })
  | (CardVersion & { type: 'move_card'; column_id: string; position?: number })
  | (CardVersion & { type: 'delete_card' })
  | (CardVersion & { type: 'restore_card'; column_id?: string; position?: number })
  | (CardVersion & { type: 'rename_column'; title: string })
  | (CardVersion & { type: 'assign' | 'unassign'; user_id: number });

export function deriveOperations(before: Column[], after: Column[]): Operation[] {
  const operations: Operation[] = [];
  const old = new Map(before.flatMap(column => column.cards.map(card => [card.id, { card, column: column.id }] as const)));
  const next = new Map(after.flatMap(column => column.cards.map(card => [card.id, { card, column: column.id }] as const)));
  for (const column of after) {
    const previous = before.find(item => item.id === column.id)!;
    if (previous.title !== column.title) operations.push({ type: 'rename_column', id: column.id, title: column.title, expected_version: previous.version ?? 0 });
  }
  for (const [id, { card }] of old) {
    if (!next.has(id)) operations.push({ type: 'delete_card', id, expected_version: card.version ?? 0 });
  }
  for (const column of after) {
    const previous = before.find(item => item.id === column.id)!;
    const retainedBefore = previous.cards.filter(card => next.get(card.id)?.column === column.id).map(card => card.id);
    const retainedAfter = column.cards.filter(card => old.get(card.id)?.column === column.id).map(card => card.id);
    const reordered = retainedBefore.some((id, index) => id !== retainedAfter[index]);
    column.cards.forEach((card, position) => {
      const previous = old.get(card.id);
      if (!previous) operations.push({ type: 'create_card', id: card.id, column_id: column.id, title: card.title, details: card.details, position });
      else {
        const expected_version = previous.card.version ?? 0;
        if (previous.card.title !== card.title || previous.card.details !== card.details)
          operations.push({ type: 'update_card', id: card.id, title: card.title, details: card.details, expected_version });
        if (previous.column !== column.id || reordered)
          operations.push({ type: 'move_card', id: card.id, column_id: column.id, position, expected_version });
      }
      const assignedBefore = new Set(previous?.card.assignee_ids ?? []);
      const assignedAfter = new Set(card.assignee_ids ?? []);
      const expected_version = previous?.card.version ?? 0;
      for (const user_id of assignedBefore) if (!assignedAfter.has(user_id)) operations.push({ type: 'unassign', id: card.id, user_id, expected_version });
      for (const user_id of assignedAfter) if (!assignedBefore.has(user_id)) operations.push({ type: 'assign', id: card.id, user_id, expected_version });
    });
  }
  return operations;
}
