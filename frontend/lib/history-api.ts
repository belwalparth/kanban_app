import { BoardApiError, type BoardState } from './board-api';

export type HistoryStep = { group_id: string; source: 'user' | 'assistant'; operation: string; count: number };
export type UndoState = { undo: HistoryStep | null; redo: HistoryStep | null };
export type Snapshot = { kind?: string; id?: string | number; title?: string; details?: string; column_id?: string; assignee_ids?: number[]; deleted_at?: number | null; name?: string; user_id?: number; owner_id?: number };
export type HistoryEvent = { id: number; seq: number; actor_id: number | null; actor_name: string; source: 'user' | 'assistant'; group_id: string; operation: string; action: 'apply' | 'undo' | 'redo'; related_group_id: string | null; entity_type: string | null; entity_id: string | null; before: Snapshot | null; after: Snapshot | null; created_at: number };
export type HistoryPage = { items: HistoryEvent[]; next_cursor: number | null };
export type DeletedCard = { id: string; title: string; column_id: string; version: number; deleted_at: number; allowed_actions?: import("./board").CardActions };
export type DeletedCursor = { deleted_at: number; id: string };
export type DeletedPage = { items: DeletedCard[]; next_cursor: DeletedCursor | null };

async function request<T>(path: string, method = 'GET', data?: object): Promise<T> {
  const response = await fetch(`/api/${path}`, { method, credentials: 'same-origin', cache: 'no-store',
    ...(data ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) } : {}) });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const detail = payload?.detail;
    throw new BoardApiError(response.status, response.headers.get('Retry-After'), detail?.current,
      typeof detail === 'string' ? detail : typeof detail?.message === 'string' ? detail.message : undefined);
  }
  return response.json();
}
export async function restoreHistoryValues(id: number, seq: number, cardId: string) {
  const card = await request<{ version: number }>(`boards/${id}/cards/${encodeURIComponent(cardId)}`);
  return request<BoardState>(`boards/${id}/history/${seq}/restore`, "POST", { expected_version: card.version });
}
export const getUndoState = (id: number) => request<UndoState>(`boards/${id}/undo-state`);
export const changeHistory = (id: number, action: 'undo' | 'redo', groupId: string) => request<BoardState>(`boards/${id}/${action}`, 'POST', { group_id: groupId });
export function getHistory(id: number, cardId?: string, before?: number): Promise<HistoryPage> {
  const query = new URLSearchParams();
  if (cardId !== undefined) query.set('card_id', cardId);
  if (before !== undefined) query.set('before', String(before));
  return request(`boards/${id}/history${query.size ? '?' + query : ''}`);
}
export function getDeletedCards(id: number, cursor?: DeletedCursor): Promise<DeletedPage> {
  const query = new URLSearchParams();
  if (cursor) { query.set('before_time', String(cursor.deleted_at)); query.set('before_id', cursor.id); }
  return request(`boards/${id}/deleted-cards${query.size ? '?' + query : ''}`);
}
