"use client";

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BoardApiError, type BoardPerson } from '@/lib/board-api';
import { getHistory, getDeletedCards, type HistoryPage, type DeletedPage, type DeletedCard, type UndoState, type Snapshot } from '@/lib/history-api';
import type { Column } from '@/lib/board';

const labels: Record<string, string> = { create_card: 'Created card', update_card: 'Edited card', move_card: 'Moved card', delete_card: 'Deleted card', restore_card: 'Restored card', rename_column: 'Renamed column', assign: 'Assigned member', unassign: 'Unassigned member', create_board: 'Created board', rename_board: 'Renamed board', join_board: 'Joined board', leave_board: 'Left board', remove_member: 'Removed member', transfer_ownership: 'Transferred ownership', create_invitation: 'Created invitation', revoke_invitation: 'Revoked invitation', noop: 'Unchanged action' };

function changes(before: Snapshot | null, after: Snapshot | null, columns: Column[], people: BoardPerson[]) {
  const names = (ids?: number[]) => ids?.map(id => people.find(person => person.user_id === id)?.name ?? 'Former member').join(', ') || 'Unassigned';
  const column = (id?: string) => columns.find(item => item.id === id)?.title ?? '';
  const values = [
    ['Title', before?.title ?? before?.name ?? '', after?.title ?? after?.name ?? ''],
    ['Details', before?.details ?? '', after?.details ?? ''],
    ['Column', column(before?.column_id), column(after?.column_id)],
    ['Assignees', names(before?.assignee_ids), names(after?.assignee_ids)],
    ['Status', before?.kind === 'card' ? before.deleted_at == null ? 'Active' : 'Deleted' : '', after?.kind === 'card' ? after.deleted_at == null ? 'Active' : 'Deleted' : ''],
  ];
  return values.filter(([, previous, next]) => previous !== next);
}

export function HistoryPanel({ boardId, revision, cardId, cardTitle, columns, people, pending, blocked, error, undoState, onUndo, onRedo, onRestore, onClose, onSelectCard, onReloadBoard, onSessionExpired, onAccessLost, canRestoreHistory = false, onRestoreHistory }: {
  canRestoreHistory?: boolean; onRestoreHistory?: (seq: number, cardId: string) => Promise<boolean>;
  boardId: number; revision: number; cardId?: string; cardTitle?: string; columns: Column[]; people: BoardPerson[];
  pending: boolean; blocked: boolean; error?: string; undoState: UndoState | null; onUndo: () => void; onRedo: () => void; onReloadBoard: () => void;
  onRestore: (card: DeletedCard) => Promise<boolean>; onClose: () => void;
  onSelectCard: (id: string | null, title?: string) => void; onSessionExpired?: () => void; onAccessLost: (id: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const deletedTab = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState<'activity' | 'deleted'>('activity');
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<{ key: string; history: HistoryPage; deleted: DeletedPage } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [pagePending, setPagePending] = useState(false);
  const [notice, setNotice] = useState('');
  const key = JSON.stringify([boardId, revision, cardId, attempt]);
  const loading = data?.key !== key;
  const deleted = tab === 'deleted' && cardId === undefined;
  useLayoutEffect(() => {
    mounted.current = true;
    const element = dialog.current!;
    const trigger = document.activeElement as HTMLElement;
    element.showModal();
    return () => {
      mounted.current = false; element.close();
      queueMicrotask(() => { if (trigger.isConnected) trigger.focus(); else document.getElementById('board-history-button')?.focus(); });
    };
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([getHistory(boardId, cardId), cardId === undefined ? getDeletedCards(boardId) : Promise.resolve({ items: [], next_cursor: null })]).then(([history, deleted]) => {
      if (active) { setData({ key, history, deleted }); setLoadError(''); }
    }).catch(failure => {
      if (!active) return;
      if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
      if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(boardId);
      setLoadError('Could not load history. Select Refresh history to try again.');
    });
    return () => { active = false; };
  }, [boardId, cardId, key, onSessionExpired, onAccessLost]);
  async function more() {
    if (!data || loading || pagePending) return;
    setPagePending(true);
    try {
      if (deleted && data.deleted.next_cursor) {
        const page = await getDeletedCards(boardId, data.deleted.next_cursor);
        if (mounted.current) setData(current => current?.key === key ? { ...current, deleted: { ...page, items: [...current.deleted.items, ...page.items] } } : current);
      } else if (!deleted && data.history.next_cursor) {
        const page = await getHistory(boardId, cardId, data.history.next_cursor);
        if (mounted.current) setData(current => current?.key === key ? { ...current, history: { ...page, items: [...current.history.items, ...page.items] } } : current);
      }
    } catch (failure) {
      if (mounted.current) {
        if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
        if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(boardId);
        setLoadError('Could not load the next page. Try Load more again.');
      }
    }
    finally { if (mounted.current) setPagePending(false); }
  }
  return <dialog ref={dialog} className="history-panel" aria-labelledby="history-title" onCancel={event => { if (pending) event.preventDefault(); else onClose(); }}>
    <header className="history-heading"><h2 id="history-title">{cardId ? `Card history: ${cardTitle ?? 'Card'}` : 'Board history'}</h2><button className="quiet-button" disabled={pending} onClick={onClose}>Close history</button></header>
    <p>Undo and redo apply to your card and column changes. Access and ownership changes stay in history. Restoring earlier values keeps only current Members and the Owner as assignees.</p>
    <div className="history-actions"><button className="quiet-button" disabled={pending || blocked || !undoState?.undo} onClick={onUndo}>Undo last change</button><button className="quiet-button" disabled={pending || blocked || !undoState?.redo} onClick={onRedo}>Redo last change</button><button className="quiet-button" disabled={pending || pagePending} onClick={() => setAttempt(value => value + 1)}>Refresh history</button></div>
    {cardId ? <button className="quiet-button" disabled={pending} onClick={() => { setTab('activity'); onSelectCard(null); }}>All board history</button> : <div className="history-actions" aria-label="History view"><button className="quiet-button" aria-pressed={!deleted} onClick={() => setTab('activity')}>Activity</button><button ref={deletedTab} className="quiet-button" aria-pressed={deleted} onClick={() => setTab('deleted')}>Deleted cards</button></div>}
    {(loadError || error) && <p role="alert">{loadError || error}</p>}
    {blocked && <button className="quiet-button" disabled={pending} onClick={onReloadBoard}>Reload board</button>}
    {notice && <p role="status">{notice}</p>}
    {loading || !data ? <p role="status">{loadError ? 'History has not loaded.' : 'Loading history...'}</p> : deleted ? <>
      {!data.deleted.items.length && <p>No deleted cards.</p>}
      <ul className="history-list">{data.deleted.items.map(card => <li key={card.id}><h3>{card.title}</h3><p>Deleted <time dateTime={new Date(card.deleted_at * 1000).toISOString()}>{new Date(card.deleted_at * 1000).toLocaleString()}</time></p><button className="quiet-button" disabled={pending || blocked || card.allowed_actions?.restore_card?.allowed === false} title={card.allowed_actions?.restore_card?.reason ?? undefined} aria-label={`Restore ${card.title}`} onClick={async () => { if (await onRestore(card) && mounted.current) { setNotice(`${card.title} restored.`); deletedTab.current?.focus(); } }}>Restore card</button><button className="quiet-button" disabled={pending} onClick={() => { setTab('activity'); onSelectCard(card.id, card.title); }}>View card history</button></li>)}</ul>
    </> : <>
      {!data.history.items.length && <p>No history recorded yet.</p>}
      <ol className="history-list">{data.history.items.map(event => <li key={event.id}>
        <h3>{event.action === 'undo' ? 'Undo: ' : event.action === 'redo' ? 'Redo: ' : ''}{labels[event.operation] ?? 'Board changed'}</h3>
        <p>{event.actor_name}{event.source === 'assistant' ? ' · Assistant' : ''} · <time dateTime={new Date(event.created_at * 1000).toISOString()}>{new Date(event.created_at * 1000).toLocaleString()}</time></p>
        {(event.after?.title || event.before?.title) && <p>{event.after?.title ?? event.before?.title}</p>}
        {!!changes(event.before, event.after, columns, people).length && <details><summary>Show changes</summary><dl>{changes(event.before, event.after, columns, people).map(([label, previous, next]) => <div key={label}><dt>{label}</dt><dd><span>Before: {previous || 'Empty'}</span><span>After: {next || 'Empty'}</span></dd></div>)}</dl></details>}
        {canRestoreHistory && event.entity_type === "card" && event.after && event.entity_id && <button className="quiet-button" disabled={pending || blocked} onClick={async () => { if (await onRestoreHistory?.(event.seq, event.entity_id!) && mounted.current) setNotice("Earlier card values restored."); }}>Restore these values</button>}
        {!cardId && event.entity_type === 'card' && event.entity_id && <button className="quiet-button" disabled={pending} onClick={() => onSelectCard(event.entity_id, event.after?.title ?? event.before?.title)}>View card history</button>}
      </li>)}</ol>
    </>}
    {!loading && data && (deleted ? data.deleted.next_cursor : data.history.next_cursor) != null && <button className="quiet-button" disabled={pending || pagePending} onClick={() => void more()}>{pagePending ? 'Loading more...' : 'Load more'}</button>}
  </dialog>;
}
