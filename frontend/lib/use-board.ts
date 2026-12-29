"use client";

import { useEffect, useRef, useState } from "react";
import { BoardApiError, rateLimitMessage, loadBoard, saveBoard, applyOperations, type BoardState } from "./board-api";
import { getUndoState, changeHistory, type UndoState } from './history-api';
import type { Operation } from './operations';
import type { Column } from "./board";
import { sendChat, type ChatMessage, type ChatResult } from "./chat-api";

export function useBoard(onSessionExpired: (() => void) | undefined, boardId: number,
  onPendingChange: (pending: boolean) => void, onRevisionChange: (id: number, revision: number) => void,
  onAccessLost: (id: number) => void, canRefresh: () => boolean) {
  const [state, setState] = useState<BoardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [chatting, setChatting] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef(false);
  const chatAwaiting = useRef(false);
  const mounted = useRef(false);
  const version = useRef(0);
  const lastChangeGroup = useRef<string | null>(null);
  const [undoState, setUndoState] = useState<(UndoState & { revision: number; error?: string }) | null>(null);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const revision = state?.revision;
  useEffect(() => {
    if (revision === undefined) return;
    let active = true;
    getUndoState(boardId).then(status => { if (active) setUndoState({ ...status, revision }); }).catch(failure => {
      if (!active) return;
      if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
      if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(boardId);
      setUndoState({ undo: null, redo: null, revision, error: 'Undo status is unavailable. Reload history to try again.' });
    });
    return () => { active = false; };
  }, [revision, boardId, historyAttempt, onSessionExpired, onAccessLost]);

  useEffect(() => {
    let active = true;
    let latestFocus = 0;
    async function focus() {
      const focusId = ++latestFocus;
      const startedAt = version.current;
      try {
        const latest = await loadBoard(boardId);
        if (!active || focusId !== latestFocus || startedAt !== version.current || inFlight.current || !canRefresh()) return;
        setState(previous => latest.revision >= (previous?.revision ?? -1) ? latest : previous);
        onRevisionChange(boardId, latest.revision);
      } catch (failure) {
        if (!active || focusId !== latestFocus) return;
        if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
        if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(boardId);
      }
    }
    window.addEventListener("focus", focus);
    return () => { active = false; window.removeEventListener("focus", focus); };
  }, [boardId, canRefresh, onAccessLost, onRevisionChange, onSessionExpired]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let active = true;
    loadBoard(boardId).then((board) => {
      if (active) { setState(board); onRevisionChange(boardId, board.revision); setBlocked(false); setError(""); }
    }).catch((failure) => {
      if (!active) return;
      if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
      if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(boardId);
      setError(failure instanceof BoardApiError && failure.status === 401
        ? "Your session expired. Please sign in again." : failure instanceof BoardApiError && failure.status === 404
          ? "This board is unavailable. Choose another board or reload the list." : "Couldn't load your board. Please try again.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt, boardId, onSessionExpired, onRevisionChange, onAccessLost]);

  function reload() {
    if (inFlight.current) return;
    version.current += 1;
    setLoading(true);
    setAttempt((value) => value + 1);
  }
  async function write(action: () => Promise<BoardState>): Promise<"saved" | "failed" | "conflict"> {
    if (!state || inFlight.current || loading || blocked) return "failed";
    inFlight.current = true;
    version.current += 1;
    onPendingChange(true);
    setSaving(true);
    setError("");
    try {
      const saved = await action();
      if (!mounted.current) return "failed";
      setState(saved);
      lastChangeGroup.current = saved.change_group_id ?? null;
      onRevisionChange(boardId, saved.revision);
      return "saved";
    } catch (failure) {
      if (!mounted.current) return "failed";
      if (failure instanceof BoardApiError && failure.status === 401) {
        onSessionExpired?.();
        setError("Your session expired. Please sign in again.");
      } else if (failure instanceof BoardApiError && failure.status === 404) {
        onAccessLost(boardId);
      } else if (failure instanceof BoardApiError && failure.status === 409) {
        setBlocked(true);
        try {
          const latest = await loadBoard(boardId);
          if (!mounted.current) return "failed";
          setState(latest);
          onRevisionChange(boardId, latest.revision);
          setBlocked(false);
          setError(failure.reason ? `${failure.reason} The latest board is loaded; your edit was not saved.` : "This board changed elsewhere. The latest version is loaded; your edit was not saved.");
        } catch (reloadFailure) {
          if (!mounted.current) return "failed";
          if (reloadFailure instanceof BoardApiError && reloadFailure.status === 401) onSessionExpired?.();
          if (reloadFailure instanceof BoardApiError && reloadFailure.status === 404) onAccessLost(boardId);
          setError("This board changed elsewhere. Couldn't load the latest version. Reload the board before editing.");
        }
        return "conflict";
      } else if (failure instanceof BoardApiError && [413, 422].includes(failure.status)) {
        setError("The board couldn't be accepted. Check your changes and shorten large card text before saving again.");
      } else setError("Couldn't save your changes. Please try again.");
      return "failed";
    } finally {
      inFlight.current = false;
      if (mounted.current) { setSaving(false); onPendingChange(false); }
    }
  }
  function save(columns: Column[]) {
    const current = state;
    return current ? write(() => saveBoard({ ...current, board: { columns } }, boardId, current.board)) : Promise.resolve('failed' as const);
  }
  const operate = (operations: Operation[]) => write(() => applyOperations(boardId, operations));
  const undo = (groupId: string) => write(() => changeHistory(boardId, 'undo', groupId));
  const redo = (groupId: string) => write(() => changeHistory(boardId, 'redo', groupId));
  function finishChat() {
    if (!chatAwaiting.current) return;
    chatAwaiting.current = false;
    inFlight.current = false;
    if (mounted.current) { setChatting(false); onPendingChange(false); }
  }
  async function chat(message: string, history: ChatMessage[]): Promise<ChatResult> {
    if (!state || inFlight.current || loading || blocked) return { error: "Wait for the board to be ready before sending." };
    inFlight.current = true;
    chatAwaiting.current = true;
    version.current += 1;
    onPendingChange(true);
    setChatting(true);
    setError("");
    try {
      const response = await sendChat(state.revision, message, history, boardId);
      if (!mounted.current) return { error: "Your session has ended." };
      setState(response.state);
      lastChangeGroup.current = response.state.change_group_id ?? null;
      onRevisionChange(boardId, response.state.revision);
      return { response };
    } catch (failure) {
      if (!mounted.current) return { error: "Your session has ended." };
      const status = failure instanceof BoardApiError ? failure.status : 0;
      if (status === 401) {
        onSessionExpired?.();
        return { error: "Your session expired. Please sign in again." };
      }
      if (status === 404) { onAccessLost(boardId); return { error: "Your access to this board has ended." }; }
      if (status === 409) {
        setBlocked(true);
        try {
          const latest = await loadBoard(boardId);
          if (!mounted.current) return { error: "Your session has ended." };
          setState(latest);
          onRevisionChange(boardId, latest.revision);
          setBlocked(false);
          return { error: "This board changed elsewhere. The latest version is loaded. Review it before sending again." };
        } catch (reloadFailure) {
          if (!mounted.current) return { error: "Your session has ended." };
          if (reloadFailure instanceof BoardApiError && reloadFailure.status === 401) onSessionExpired?.();
          if (reloadFailure instanceof BoardApiError && reloadFailure.status === 404) onAccessLost(boardId);
          setError("Couldn't load the latest board. Reload the board before editing or sending again.");
          return { error: "This board changed elsewhere. Reload the board before sending again." };
        }
      }
      if (status === 429 && failure instanceof BoardApiError) return { error: rateLimitMessage(failure) };
      if (![413, 422, 502, 503, 504].includes(status)) {
        setBlocked(true);
        setError("Couldn't confirm the AI result. Reload the board and review it before sending again.");
      }
      return { error: status === 502 ? "The AI returned an unusable response. You can try again."
        : status === 503 ? "AI is unavailable or busy. Please try again later."
        : status === 504 ? "The AI took too long to respond. You can try again."
        : status === 413 ? "This request is too large. Shorten your message and try again."
        : status === 422 ? "The message couldn't be accepted. Edit it and try again."
        : "Couldn't confirm the result. Reload the board and review it before sending again." };
    } finally {
      // Mounted callers release after persisting the reply/draft in their UI memory.
      if (!mounted.current) { inFlight.current = false; chatAwaiting.current = false; }
    }
  }
  return { state, loading, saving, chatting, blocked, error, save, reload, chat, finishChat, operate, undo, redo, lastChangeGroup,
    undoState: undoState?.revision === revision ? undoState : null, reloadHistory: () => setHistoryAttempt(value => value + 1) };
}
