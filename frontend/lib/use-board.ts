"use client";
import { restoreHistoryValues } from "./history-api";

import { useCallback, useEffect, useRef, useState } from 'react';
import { BoardApiError, rateLimitMessage, loadBoard, loadSequence, saveBoard, applyOperations, type BoardState } from './board-api';
import { getUndoState, changeHistory, type UndoState } from './history-api';
import { deriveOperations, type Operation } from './operations';
import { optimisticColumns } from './optimistic';
import type { Column } from './board';
import { sendChat, confirmChat, type ChatMessage, type ChatResult, type ChatResponse } from './chat-api';

type Outcome = 'saved' | 'failed' | 'conflict';
export function useBoard(onSessionExpired: (() => void) | undefined, boardId: number,
  onPendingChange: (pending: boolean) => void, onRevisionChange: (id: number, revision: number, role?: 'owner' | 'member' | 'viewer') => void,
  onAccessLost: (id: number) => void, canRefresh: () => boolean) {
  const [state, setState] = useState<BoardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [chatting, setChatting] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const canonical = useRef<BoardState | null>(null);
  const pending = useRef(new Map<symbol, { operations: Operation[]; keys: string[] }>());
  const exclusive = useRef(false);
  const chatAwaiting = useRef(false);
  const mounted = useRef(false);
  const lastChangeGroup = useRef<string | null>(null);
  const [undoState, setUndoState] = useState<(UndoState & { revision: number; error?: string }) | null>(null);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const revision = state?.revision;
  const publish = useCallback(() => {
    const base = canonical.current;
    if (!mounted.current || !base) return;
    let columns = base.board.columns;
    for (const layer of pending.current.values()) columns = optimisticColumns(columns, layer.operations);
    setState({ ...base, board: { columns } });
    setSaving(pending.current.size > 0 || exclusive.current);
    onPendingChange(pending.current.size > 0 || exclusive.current || chatAwaiting.current);
  }, [onPendingChange]);
  const adopt = useCallback((next: BoardState) => {
    if (!mounted.current || next.revision < (canonical.current?.revision ?? -1)) return;
    canonical.current = next; onRevisionChange(boardId, next.revision, next.role); publish();
  }, [boardId, onRevisionChange, publish]);
  const authFailure = useCallback((failure: unknown) => {
    if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
    if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(boardId);
  }, [boardId, onAccessLost, onSessionExpired]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let active = true;
    loadBoard(boardId).then(board => { if (active) { adopt(board); setBlocked(false); setError(''); } })
      .catch(failure => { if (active) { authFailure(failure); setError("Couldn't load your board. Please try again."); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt, boardId, adopt, authFailure]);
  useEffect(() => {
    if (revision === undefined) return;
    let active = true;
    getUndoState(boardId).then(status => { if (active) setUndoState({ ...status, revision }); })
      .catch(failure => { if (active) { authFailure(failure); setUndoState({ undo: null, redo: null, revision, error: 'Undo status is unavailable. Reload history to try again.' }); } });
    return () => { active = false; };
  }, [revision, boardId, historyAttempt, authFailure]);
  useEffect(() => {
    let active = true, running = false, delay = 5000;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(full = false) {
      if (!active || running || document.visibilityState === 'hidden' || !canRefresh()) return;
      running = true;
      try {
        if (full || (await loadSequence(boardId)).revision > (canonical.current?.revision ?? -1)) {
          const next = await loadBoard(boardId); if (active) adopt(next);
        }
        delay = 5000;
      } catch (failure) { if (active) authFailure(failure); delay = Math.min(delay * 2, 60000); }
      finally { running = false; }
    }
    function schedule() { timer = setTimeout(async () => { await refresh(); if (active) schedule(); }, delay); }
    const focus = () => { void refresh(true); };
    const visibility = () => { if (document.visibilityState !== 'hidden') void refresh(); };
    schedule(); window.addEventListener('focus', focus); document.addEventListener('visibilitychange', visibility);
    return () => { active = false; clearTimeout(timer); window.removeEventListener('focus', focus); document.removeEventListener('visibilitychange', visibility); };
  }, [boardId, canRefresh, adopt, authFailure]);
  function reload() { if (pending.current.size || exclusive.current || chatAwaiting.current) return; setLoading(true); setAttempt(value => value + 1); }
  const isPending = (id: string, column = false) => [...pending.current.values()].some(layer => layer.keys.includes(`${column ? 'column' : 'card'}:${id}`));
  async function write(action: () => Promise<BoardState>, operations: Operation[] = [], global = false): Promise<Outcome> {
    const keys = operations.map(op => `${op.type === 'rename_column' ? 'column' : 'card'}:${op.id}`);
    if (!canonical.current || loading || blocked || exclusive.current || keys.some(key => [...pending.current.values()].some(layer => layer.keys.includes(key))) || global && (pending.current.size > 0 || chatAwaiting.current)) return 'failed';
    const token = Symbol(); pending.current.set(token, { operations, keys }); exclusive.current = global;
    setError(''); publish();
    try {
      const saved = await action();
      if (!mounted.current) return 'failed';
      pending.current.delete(token); lastChangeGroup.current = saved.change_group_id ?? null; adopt(saved);
      return 'saved';
    } catch (failure) {
      if (!mounted.current) return 'failed';
      pending.current.delete(token); publish(); authFailure(failure);
      if (failure instanceof BoardApiError && failure.status === 409) {
        setBlocked(true);
        try {
          const latest = await loadBoard(boardId); if (!mounted.current) return 'failed';
          adopt(latest); setBlocked(false);
          setError(failure.reason ? `${failure.reason} The latest board is loaded; your edit was not saved.` : 'This board changed elsewhere. The latest version is loaded; your edit was not saved.');
        } catch (reloadFailure) { if (mounted.current) { authFailure(reloadFailure); setError("This board changed elsewhere. Couldn't load the latest version. Reload the board before editing."); } }
        return 'conflict';
      }
      setError(failure instanceof BoardApiError && failure.status === 403 ? failure.reason ?? 'Your current role does not permit this change. Reload the board to review your access.'
        : failure instanceof BoardApiError && failure.status === 429 ? rateLimitMessage(failure)
        : failure instanceof BoardApiError && [413, 422].includes(failure.status) ? "The board couldn't be accepted. Check your changes and shorten large card text before saving again."
        : "Couldn't save your changes. Please try again.");
      return 'failed';
    } finally { pending.current.delete(token); if (global) exclusive.current = false; publish(); }
  }
  function save(columns: Column[], before = state?.board.columns) {
    const current = canonical.current;
    if (!current || !before) return Promise.resolve('failed' as const);
    const operations = deriveOperations(before, columns);
    return operations.length ? write(() => saveBoard({ ...current, board: { columns } }, boardId, { columns: before }), operations) : Promise.resolve('saved' as const);
  }
  const operate = (operations: Operation[]) => write(() => applyOperations(boardId, operations), operations);
  const restoreHistory = (seq: number, cardId: string) => write(() => restoreHistoryValues(boardId, seq, cardId), [], true);
  const undo = (groupId: string) => write(() => changeHistory(boardId, 'undo', groupId), [], true);
  const redo = (groupId: string) => write(() => changeHistory(boardId, 'redo', groupId), [], true);
  function finishChat() {
    if (!chatAwaiting.current) return;
    chatAwaiting.current = false;
    if (mounted.current) { setChatting(false); publish(); }
  }
  async function requestAssistant(action: (current: BoardState) => Promise<ChatResponse>, confirmation = false): Promise<ChatResult> {
    const current = canonical.current;
    if (!current || pending.current.size || exclusive.current || chatAwaiting.current || loading || blocked) return { error: 'Wait for the board to be ready before sending.' };
    chatAwaiting.current = true; onPendingChange(true); setChatting(true); setError('');
    try {
      const response = await action(current);
      if (!mounted.current) return { error: 'Your session has ended.' };
      adopt(response.state); lastChangeGroup.current = response.state.change_group_id ?? null;
      return { response };
    } catch (failure) {
      if (!mounted.current) return { error: 'Your session has ended.' };
      authFailure(failure);
      const status = failure instanceof BoardApiError ? failure.status : 0;
      if (status === 401) return { error: 'Your session expired. Please sign in again.' };
      if (status === 404) return { error: 'Your access to this board has ended.' };
      if (status === 403) return { error: failure instanceof BoardApiError ? failure.reason ?? 'Your current permissions do not allow these changes.' : 'Change not permitted.', discardProposal: confirmation };
      if (status === 409) {
        setBlocked(true);
        try { const latest = await loadBoard(boardId); if (!mounted.current) return { error: 'Your session has ended.' }; adopt(latest); setBlocked(false); return { error: confirmation ? 'This board changed since the preview. Review the latest board and request a new proposal.' : 'This board changed elsewhere. The latest version is loaded. Review it before sending again.', discardProposal: confirmation }; }
        catch (reloadFailure) { if (mounted.current) { authFailure(reloadFailure); setError("Couldn't load the latest board. Reload the board before editing or sending again."); } return { error: 'This board changed elsewhere. Reload the board before sending again.' }; }
      }
      if (confirmation && status === 422) return { error: 'This preview is invalid or expired. Request a new proposal.', discardProposal: true };
      if (status === 429 && failure instanceof BoardApiError) return { error: rateLimitMessage(failure) };
      if (confirmation) {
        if (status === 413) return { error: 'This preview is too large. Request a smaller proposal.', discardProposal: true };
        setBlocked(true); setError("Couldn't confirm whether the changes were saved. Reload the board and review it before sending again.");
        return { error: "Couldn't confirm whether the changes were saved. Reload the board before requesting a new proposal.", discardProposal: true };
      }
      if (!confirmation && ![413, 422, 502, 503, 504].includes(status)) return { error: "Couldn't get an assistant reply. No changes were saved. You can send the message again." };
      return { error: status === 502 ? 'The AI returned an unusable response. You can try again.'
        : status === 503 ? 'AI is unavailable or busy. Please try again later.'
        : status === 504 ? 'The AI took too long to respond. You can try again.'
        : status === 413 ? 'This board or message is too large for the assistant. You can still edit the board manually.'
        : status === 422 ? failure instanceof BoardApiError && failure.reason ? failure.reason : "The message couldn't be accepted. Edit it and try again."
        : "Couldn't confirm the result. Reload the board and review it before sending again.", discardProposal: confirmation };
    }
  }
  const chat = (message: string, history: ChatMessage[]) => requestAssistant(current => sendChat(current.revision, message, history, boardId));
  const confirm = (token: string) => requestAssistant(() => confirmChat(token, boardId), true);
  return { state, loading, saving, chatting, blocked, error, save, reload, chat, confirm, finishChat, operate, undo, redo, lastChangeGroup, isPending, getCanonical: () => canonical.current, restoreHistory,
    undoState: undoState?.revision === revision ? undoState : null, reloadHistory: () => setHistoryAttempt(value => value + 1) };
}
