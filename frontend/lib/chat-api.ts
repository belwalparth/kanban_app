import { BoardApiError, type BoardState } from "./board-api";
import type { Operation } from './operations';

export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ChatProposal = { revision: number; operations: Operation[]; expires_in: number; changes: { action: string; item: string; destructive: boolean; fields: { name: string; before: string; after: string }[] }[] };
export type PendingProposal = { proposal: ChatProposal; token: string; request: string };
export type ChatResponse = { reply: string; updated: boolean; state: BoardState; proposal?: ChatProposal | null; confirmation_token?: string | null };
export type ChatResult = { response: ChatResponse; error?: never } | { error: string; response?: never; discardProposal?: boolean };
export type ChatMemory = { history: ChatMessage[]; draft: string; error: string; notice: string; pendingProposal?: PendingProposal };

export async function sendChat(revision: number, message: string, history: ChatMessage[], boardId: number): Promise<ChatResponse> {
  const response = await fetch(`/api/boards/${boardId}/chat`, {
    method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revision, message, history: history.slice(-20) }),
  });
  if (!response.ok) { const detail = (await response.json().catch(() => null))?.detail; throw new BoardApiError(response.status, response.headers.get("Retry-After"), undefined, typeof detail === "string" ? detail : undefined); }
  return response.json();
}

export async function confirmChat(token: string, boardId: number): Promise<ChatResponse> {
  const response = await fetch(`/api/boards/${boardId}/chat/confirm`, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
  });
  if (!response.ok) { const detail = (await response.json().catch(() => null))?.detail; throw new BoardApiError(response.status, response.headers.get("Retry-After"), undefined, typeof detail === "string" ? detail : undefined); }
  return response.json();
}
