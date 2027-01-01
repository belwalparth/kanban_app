import type { Column, Permission } from "./board";
import { deriveOperations, type Operation } from './operations';

export type BoardPerson = { user_id: number; name: string; role: 'owner' | 'member' | 'viewer' };
export type BoardState = { revision: number; board: { columns: Column[] }; people?: BoardPerson[]; change_group_id?: string | null; role?: 'owner' | 'member' | 'viewer'; pending_owner_id?: number | null; allowed_actions?: { create_in?: Record<string, Permission>; rename_column?: Permission; restore_history?: Permission } };
export type BoardSummary = { id: number; name: string; revision: number; role?: "owner" | "member" | "viewer" };
export class BoardApiError extends Error {
  constructor(public status: number, public retryAfter?: string | null, public current?: unknown, public reason?: string) { super("Board request failed"); }
}
export async function readBoardApiError(response: Response): Promise<BoardApiError> {
  const detail = (await response.json().catch(() => null))?.detail;
  const reason = typeof detail === 'string' ? detail : typeof detail?.message === 'string' ? detail.message : undefined;
  return new BoardApiError(response.status, response.headers.get('Retry-After'), detail?.current, reason);
}
export function rateLimitMessage(error: BoardApiError) {
  const seconds = Number(error.retryAfter);
  return Number.isFinite(seconds) && seconds > 0
    ? `Too many requests. Try again in ${Math.ceil(seconds)} seconds.`
    : "Too many requests. Wait a minute and try again.";
}
export async function listBoards(): Promise<BoardSummary[]> {
  const response = await fetch("/api/boards", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw await readBoardApiError(response);
  return response.json();
}
export async function createBoard(name: string): Promise<BoardSummary> {
  return changeBoardMetadata("/api/boards", "POST", { name });
}
export async function renameBoard(id: number, name: string, revision: number): Promise<BoardSummary> {
  return changeBoardMetadata(`/api/boards/${id}`, "PATCH", { name, revision });
}
async function changeBoardMetadata(url: string, method: string, data: object): Promise<BoardSummary> {
  const response = await fetch(url, { method, credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  if (!response.ok) throw await readBoardApiError(response);
  return response.json();
}
export async function loadBoard(boardId: number): Promise<BoardState> {
  const response = await fetch(`/api/boards/${boardId}`, { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw await readBoardApiError(response);
  return response.json();
}
export async function loadSequence(boardId: number): Promise<{ revision: number }> {
  const response = await fetch(`/api/boards/${boardId}/sequence`, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw await readBoardApiError(response);
  return response.json();
}
export async function saveBoard(state: BoardState, boardId: number, before: BoardState['board']): Promise<BoardState> {
  const operations = deriveOperations(before.columns, state.board.columns);
  return operations.length ? applyOperations(boardId, operations) : state;
}
export async function applyOperations(boardId: number, operations: Operation[]): Promise<BoardState> {
  const response = await fetch(`/api/boards/${boardId}/operations`, {
    method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operations }),
  });
  if (!response.ok) throw await readBoardApiError(response);
  return response.json();
}
