"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DndContext, PointerSensor, KeyboardSensor, useSensor, useSensors, closestCorners, type DragOverEvent, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { boardKeyboardCoordinates } from '@/lib/drag-coordinates';
import { BoardCard, BoardColumn } from './BoardCard';
import { MoveCard } from './MoveCard';
import { HistoryPanel } from './HistoryPanel';
import { CardEditor } from './CardEditor';
import { ColumnTitle } from './ColumnTitle';
import { ChatSidebar } from './ChatSidebar';
import { useBoard } from '@/lib/use-board';
import type { ChatMemory, ChatMessage } from '@/lib/chat-api';
import { addCardToColumn, createCard, deleteCardFromColumn, editCardInColumn, moveCardBetweenColumns, renameColumnTitle, type Card } from '@/lib/board';

export function BoardView({ boardId, name, userId, locked, onSessionExpired, onPendingChange, onDraftChange, onRevisionChange, onAccessLost, chatMemory, onChatMemoryChange }: {
  boardId: number; name: string; userId?: number; locked: boolean; onSessionExpired?: () => void;
  onPendingChange: (pending: boolean) => void; onDraftChange: (dirty: boolean) => void;
  onRevisionChange: (id: number, revision: number, role?: 'owner' | 'member' | 'viewer') => void; onAccessLost: (id: number) => void;
  chatMemory?: ChatMemory; onChatMemoryChange: (memory: ChatMemory) => void;
}) {
  type Editor = { columnId: string; card?: Card; draftId?: string; draft?: { title: string; details: string; columnId: string; assigneeIds: number[] }; failed?: boolean };
  const [editor, setEditor] = useState<Editor | null>(null);
  const [recovery, setRecovery] = useState<Editor[]>([]);
  const recoveryRef = useRef<Editor[]>([]);
  const savingDrafts = useRef(0);
  const alive = useRef(true);
  useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const [move, setMove] = useState<{ card: Card; columnId: string } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [hasProposal, setHasProposal] = useState(false);
  const proposalOpen = useRef(false);
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [mobileColumn, setMobileColumn] = useState('backlog');
  const [history, setHistory] = useState<{ cardId?: string; title?: string } | null>(null);
  const [deletedNotice, setDeletedNotice] = useState<{ text: string; groupId: string; label?: string } | null>(null);
  const [drop, setDrop] = useState<{ columnId: string; beforeId?: string } | null>(null);
  const dropRef = useRef<typeof drop>(null);
  function updateDrop(next: typeof drop) { dropRef.current = next; setDrop(next); }
  const editorOpen = useRef(false), historyOpen = useRef(false), moving = useRef(false);
  const dragging = useRef(false);
  const dirtyColumns = useRef(new Set<string>());
  const columnsRegion = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => () => { editorOpen.current = false; historyOpen.current = false; moving.current = false; dirtyColumns.current.clear(); onDraftChange(false); onPendingChange(false); }, [onDraftChange, onPendingChange]);
  const canRefresh = useCallback(() => !locked && !dragging.current, [locked]);
  const { state, loading, saving, chatting, blocked, error, save, reload, chat, confirm, finishChat, operate, undo, redo, undoState, lastChangeGroup, reloadHistory, isPending, getCanonical, restoreHistory } = useBoard(onSessionExpired, boardId, onPendingChange, onRevisionChange, onAccessLost, canRefresh);
  useEffect(() => {
    if (!saving && !recovery.length && !hasProposal) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [saving, recovery.length, hasProposal]);
  const reportDraft = () => onDraftChange(proposalOpen.current || editorOpen.current || historyOpen.current || moving.current || dirtyColumns.current.size > 0 || savingDrafts.current > 0 || recoveryRef.current.length > 0);
  const onColumnDraftChange = useCallback((id: string, dirty: boolean) => { if (dirty) dirtyColumns.current.add(id); else dirtyColumns.current.delete(id); onDraftChange(proposalOpen.current || editorOpen.current || historyOpen.current || moving.current || dirtyColumns.current.size > 0 || savingDrafts.current > 0 || recoveryRef.current.length > 0); }, [onDraftChange]);
  const onProposalChange = useCallback((present: boolean) => { proposalOpen.current = present; setHasProposal(present); onDraftChange(present || editorOpen.current || historyOpen.current || moving.current || dirtyColumns.current.size > 0 || savingDrafts.current > 0 || recoveryRef.current.length > 0); }, [onDraftChange]);
  function changeEditor(next: typeof editor) { editorOpen.current = !!next; setEditor(next && !next.card ? { ...next, draftId: next.draftId ?? createCard().id } : next); reportDraft(); }
  function changeHistory(next: typeof history) { historyOpen.current = !!next; setHistory(next); if (next) setAssistantOpen(false); reportDraft(); }
  function changeMove(next: typeof move) { moving.current = !!next; setMove(next); reportDraft(); }
  const columns = state?.board.columns ?? [], people = state?.people ?? [];
  const busy = loading || blocked || locked;
  const viewer = state?.role === 'viewer';
  const createIn = state?.allowed_actions?.create_in;
  const historyBusy = busy || saving || chatting;
  const revert = useCallback(async (action: 'undo' | 'redo', groupId?: string) => {
    if (historyBusy || viewer || editorOpen.current || moving.current) return;
    const target = groupId ?? undoState?.[action]?.group_id;
    if (target && await (action === 'undo' ? undo(target) : redo(target)) === 'saved') setAnnouncement(action === 'undo' ? 'Change undone.' : 'Change redone.');
  }, [historyBusy, viewer, undoState, undo, redo]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z' || event.defaultPrevented || historyBusy || editorOpen.current || moving.current) return;
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[role="textbox"],[contenteditable]:not([contenteditable="false"])')) return;
      const action = event.shiftKey ? 'redo' : 'undo'; if (!undoState?.[action]) return;
      event.preventDefault(); void revert(action);
    };
    document.addEventListener('keydown', shortcut); return () => document.removeEventListener('keydown', shortcut);
  }, [historyBusy, revert, undoState]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: boardKeyboardCoordinates(columns.map(column => column.id)), scrollBehavior: 'auto' }));
  function matches(card: Card) {
    const ids = card.assignee_ids ?? [];
    return (assigneeFilter === 'all' || (assigneeFilter === 'unassigned' ? !ids.length : ids.includes(assigneeFilter === 'me' ? userId ?? -1 : Number(assigneeFilter)))) && `${card.title}\n${card.details}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  }
  const total = columns.reduce((sum, column) => sum + column.cards.length, 0);
  const complete = columns.find(column => column.id === 'done')?.cards.length ?? 0;
  const progress = total ? Math.round(complete / total * 100) : 0;
  async function moveCard(card: Card, columnId: string, position: number) {
    const request = operate([{ type: 'move_card', id: card.id, column_id: columnId, position, expected_version: card.version ?? 0 }]);
    changeMove(null);
    const result = await request;
    if (result === 'saved' && alive.current) setAnnouncement(`Card moved to ${columns.find(column => column.id === columnId)!.title}.`);
  }
  function dragOver(event: DragOverEvent) {
    const data = event.over?.data.current;
    if (!data?.columnId) { updateDrop(null); return; }
    if (data.cardId === event.active.data.current?.cardId) return;
    const order = columns.find(column => column.id === data.columnId)!.cards.filter(card => card.id !== event.active.data.current?.cardId);
    const index = order.findIndex(card => card.id === data.cardId);
    const rect = event.active.rect.current.translated;
    const keyboard = event.activatorEvent instanceof KeyboardEvent;
    const fullOrder = columns.find(column => column.id === data.columnId)!.cards;
    const after = keyboard ? event.active.data.current?.columnId === data.columnId && fullOrder.findIndex(card => card.id === event.active.data.current?.cardId) < fullOrder.findIndex(card => card.id === data.cardId)
      : index >= 0 && rect && rect.top + rect.height / 2 >= event.over!.rect.top + event.over!.rect.height / 2;
    updateDrop({ columnId: data.columnId, beforeId: after ? order[index + 1]?.id : data.cardId });
  }
  function dragEnd(event: DragEndEvent) {
    const destination = dropRef.current ?? (event.over?.data.current?.columnId ? { columnId: event.over.data.current.columnId, beforeId: event.over.data.current.cardId } : null);
    updateDrop(null);
    if (!event.over || !destination || busy) return;
    const source = columns.find(column => column.cards.some(card => card.id === event.active.data.current?.cardId));
    const card = source?.cards.find(item => item.id === event.active.data.current?.cardId);
    if (!source || !card || isPending(card.id)) return;
    if (card.allowed_actions?.move_to?.[destination.columnId]?.allowed === false) { setAnnouncement(card.allowed_actions.move_to[destination.columnId].reason ?? 'Move not permitted'); return; }
    const target = columns.find(column => column.id === destination.columnId)!;
    const remaining = target.cards.filter(item => item.id !== card.id);
    const position = destination.beforeId ? remaining.findIndex(item => item.id === destination.beforeId) : remaining.length;
    if (position < 0) return;
    if (source.id === target.id && source.cards.findIndex(item => item.id === card.id) === position) return;
    void moveCard(card, target.id, position);
  }
  function describePlacement() {
    const target = columns.find(column => column.id === dropRef.current?.columnId);
    if (!target) return 'Move over a column to choose a position.';
    const before = target.cards.find(card => card.id === dropRef.current?.beforeId);
    return before ? `Before ${before.title} in ${target.title}.` : `At the end of ${target.title}.`;
  }
  async function saveCard(title: string, details: string, target: string, assigneeIds: number[]) {
    if (!editor) return;
    const { card } = editor;
    const currentColumn = card ? columns.find(column => column.cards.some(item => item.id === card.id)) : undefined;
    if (card && !currentColumn) return;
    // Preserve the version captured by the editor even if polling refreshes its card.
    const before = columns.map(column => ({ ...column, cards: column.cards.map(item => item.id === card?.id ? { ...item, version: card.version } : item) }));
    const savedDraft: Editor = { ...editor, draft: { title, details, columnId: target, assigneeIds }, failed: true };
    savingDrafts.current++;
    const assignments = [...assigneeIds].sort((a, b) => a === userId ? -1 : b === userId ? 1 : a - b);
    const request = save(card ? moveCardBetweenColumns(editCardInColumn(before, currentColumn!.id, card.id, { title: title.trim(), details: details.trim(), assignee_ids: assignments }), currentColumn!.id, target, card.id) : addCardToColumn(before, target, title.trim(), details.trim(), editor.draftId, assignments), before);
    changeEditor(null);
    const result = await request;
    if (!alive.current) return;
    savingDrafts.current--;
    if (result === 'saved') { setAnnouncement(`${title} ${card ? 'updated' : 'created'}.`); reportDraft(); }
    else {
      if (result === 'conflict' && card) {
        const current = getCanonical()?.board.columns.flatMap(column => column.cards).find(item => item.id === card.id);
        if (current) savedDraft.card = { ...card, version: current.version };
      }
      if (!editorOpen.current && !historyOpen.current && !moving.current) changeEditor(savedDraft);
      else { recoveryRef.current = [...recoveryRef.current, savedDraft]; setRecovery(recoveryRef.current); reportDraft(); }
    }
  }
  async function sendChat(message: string, messages: ChatMessage[]) {
    return chat(message, messages);
  }
  async function confirmChat(token: string) {
    const before = new Set(columns.flatMap(column => column.cards.map(card => card.id)));
    const result = await confirm(token);
    if (result.response?.updated && result.response.state.change_group_id) {
      const remaining = new Set(result.response.state.board.columns.flatMap(column => column.cards.map(card => card.id)));
      const deleted = [...before].filter(id => !remaining.has(id)).length;
      if (deleted) setDeletedNotice({ text: `${deleted} ${deleted === 1 ? 'card' : 'cards'} deleted by the assistant.`, groupId: result.response.state.change_group_id, label: 'Undo assistant changes' });
    }
    return result;
  }
  if (!state) return <div className="session-retry">{loading ? <p role="status">Loading your board...</p> : <><p role="alert">{error}</p><button className="primary-button" onClick={reload}>Try again</button></>}</div>;
  const editorPending = !!editor && isPending(editor.card?.id ?? editor.draftId!);
  return <>
    <div className="board-toolbar"><h1 title={name}>{name}</h1><label className="search-label"><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="m13 13 4 4" stroke="currentColor" strokeWidth="1.5" /></svg><span className="sr-only">Search cards</span><input type="search" aria-label="Search cards" placeholder="Search cards" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <label className="assignee-filter"><span className="sr-only">Assignee</span><select aria-label="Filter by assignee" value={assigneeFilter} onChange={event => setAssigneeFilter(event.target.value)}><option value="all">All assignees</option><option value="me">Assigned to me</option><option value="unassigned">Unassigned</option>{people.map(person => <option key={person.user_id} value={person.user_id}>{person.name}</option>)}</select></label>
      <div className="board-history-actions"><button className="quiet-button" disabled={historyBusy || viewer || !!editor || !undoState?.undo} title="Undo (Ctrl/Cmd+Z)" onClick={() => void revert('undo')}>Undo</button><button className="quiet-button" disabled={historyBusy || viewer || !!editor || !undoState?.redo} title="Redo (Shift+Ctrl/Cmd+Z)" onClick={() => void revert('redo')}>Redo</button><button id="board-history-button" aria-label="Board history" className="quiet-button" disabled={historyBusy || !!editor} onClick={() => changeHistory({})}>History</button><details className="members-menu"><summary>Members</summary><ul>{people.map(person => <li key={person.user_id}>{person.name}{person.role === "owner" ? " (Owner)" : ""}</li>)}</ul></details></div>
      <button className="quiet-button assistant-launcher" aria-expanded={assistantOpen} aria-controls="assistant-panel" disabled={!!editor || locked} onClick={() => { setAssistantOpen(true); }}>Board assistant</button>
      <button className="primary-button" disabled={busy || viewer} title={viewer ? "Viewers have read-only access" : undefined} onClick={() => changeEditor({ columnId: createIn?.[mobileColumn]?.allowed === false ? "backlog" : mobileColumn })}><span aria-hidden="true">+</span>Add card</button>
    </div>
    {viewer && <p>You have read-only access. You can view cards, people and history.</p>}
    <div className="board-summary"><span aria-label={`${total} cards on this board`}>{total} cards</span><span className="board-completion" role="progressbar" aria-label="Project progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span className="completion-track" aria-hidden="true"><i style={{ width: `${progress}%` }} /></span>{complete} done</span><p role="status" data-state={error ? 'error' : saving || chatting ? 'working' : 'saved'}>{saving ? 'Saving changes...' : chatting ? 'AI request in progress...' : loading ? 'Loading your board...' : error ? 'Some changes were not saved.' : 'Your board is saved.'}</p></div>
    {error && !editor && !move && <div className="board-error"><p role="alert">{error}</p><button className="quiet-button" disabled={saving || chatting || loading} onClick={reload}>Reload board</button></div>}
    {undoState?.error && <p role="alert">{undoState.error} <button className="quiet-button" onClick={reloadHistory}>Reload history</button></p>}
    {recovery.map((draft, index) => <div className="undo-notice" key={draft.card?.id ?? draft.draftId} role="status">Changes to {draft.draft?.title || 'your card'} were not saved. <button className="quiet-button" onClick={() => { recoveryRef.current = recoveryRef.current.filter((_, item) => item !== index); setRecovery(recoveryRef.current); changeEditor(draft); }}>Reopen unsaved draft</button></div>)}
    {deletedNotice && deletedNotice.groupId === state.change_group_id && <div className="undo-notice" aria-live="polite">{deletedNotice.text} <button className="quiet-button" disabled={historyBusy} onClick={() => void revert('undo', deletedNotice.groupId)}>{deletedNotice.label ?? 'Undo deletion'}</button></div>}
    <label className="mobile-column-picker">View column <select value={mobileColumn} onChange={event => { setMobileColumn(event.target.value); columnsRegion.current?.querySelector<HTMLElement>(`[data-column="${event.target.value}"]`)?.scrollIntoView({ block: 'start', behavior: 'instant' }); }}>{columns.map(column => <option key={column.id} value={column.id}>{column.title} ({column.cards.filter(matches).length})</option>)}</select></label>
    <div className={`board-workarea${assistantOpen ? ' with-assistant' : ''}`}>
      <DndContext sensors={sensors} collisionDetection={closestCorners}
        onDragStart={() => { dragging.current = true; editorOpen.current = true; reportDraft(); }}
        onDragMove={dragOver} onDragOver={dragOver}
        onDragEnd={event => { dragging.current = false; editorOpen.current = false; reportDraft(); dragEnd(event); }}
        onDragCancel={() => { dragging.current = false; editorOpen.current = false; reportDraft(); updateDrop(null); }}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `Picked up ${active.data.current?.title ?? 'card'}.`,
            onDragOver: describePlacement,
            onDragEnd: () => 'Card dropped. Saving move.',
            onDragCancel: () => 'Move cancelled.',
          },
          screenReaderInstructions: { draggable: 'Press Space to pick up a card. Use arrow keys to move it, Space to drop, and Escape to cancel. You can also use Move to.' },
        }}>
        <div ref={columnsRegion} className="board-scroll" role="region" aria-label="Kanban columns" tabIndex={0}><div className="board-grid">{columns.map(column => <BoardColumn key={column.id} column={column} selected={mobileColumn === column.id}>
          <div className="column-header"><ColumnTitle columnId={column.id} title={column.title} version={column.version} disabled={busy || isPending(column.id, true) || state.allowed_actions?.rename_column?.allowed === false} onEditingChange={onColumnDraftChange} onRename={async (title, expectedVersion) => { const before = columns.map(item => item.id === column.id ? { ...item, version: expectedVersion } : item); const result = await save(renameColumnTitle(before, column.id, title), before); return { saved: result === 'saved', version: result === 'conflict' ? getCanonical()?.board.columns.find(item => item.id === column.id)?.version : undefined }; }} /><span className="card-count" aria-label={`${column.cards.filter(matches).length} cards`}>{column.cards.filter(matches).length}</span></div>
          <button className="add-card-button" disabled={busy || createIn?.[column.id]?.allowed === false} title={createIn?.[column.id]?.reason ?? undefined} aria-label={`Add card to ${column.title}`} onClick={() => changeEditor({ columnId: column.id })}>+ Add card</button>
          <SortableContext items={column.cards.filter(matches).map(card => `card:${card.id}`)} strategy={verticalListSortingStrategy}><div className={`card-list${drop?.columnId === column.id && !drop.beforeId ? ' insert-end' : ''}`}>{column.cards.filter(matches).map(card => <BoardCard key={card.id} card={card} columnId={column.id} people={people} pending={isPending(card.id)} disabled={busy} insertion={drop?.beforeId === card.id} onEdit={() => changeEditor({ columnId: column.id, card })} onMove={() => changeMove({ columnId: column.id, card })} onHistory={() => changeHistory({ cardId: card.id, title: card.title })} onDelete={async () => { if (await save(deleteCardFromColumn(columns, column.id, card.id)) === 'saved' && lastChangeGroup.current) setDeletedNotice({ text: `${card.title} deleted.`, groupId: lastChangeGroup.current }); }} />)}{!column.cards.some(matches) && <p className="empty-state">{query || assigneeFilter !== 'all' ? 'No matching cards.' : 'No cards'}</p>}</div></SortableContext>
        </BoardColumn>)}</div></div>
      </DndContext>
      <ChatSidebar open={assistantOpen} onClose={() => setAssistantOpen(false)} pending={chatting} disabled={saving || loading || blocked || locked || !!editor} revision={state.revision} onSend={sendChat} onConfirm={confirmChat} onProposalChange={onProposalChange} onSettled={finishChat} initialMemory={chatMemory} onMemoryChange={onChatMemoryChange} />
    </div>
    <p aria-live="polite" className="sr-only">{announcement}</p>
    {history && <HistoryPanel boardId={boardId} revision={state.revision} cardId={history.cardId} cardTitle={history.title} columns={columns} people={people} pending={saving || chatting || loading || locked} blocked={blocked} error={error} canRestoreHistory={state.allowed_actions?.restore_history?.allowed ?? false} onRestoreHistory={async (seq, cardId) => await restoreHistory(seq, cardId) === "saved"} undoState={viewer ? null : undoState} onUndo={() => void revert('undo')} onRedo={() => void revert('redo')} onReloadBoard={reload} onRestore={async card => await operate([{ type: 'restore_card', id: card.id, expected_version: card.version }]) === 'saved'} onClose={() => changeHistory(null)} onSelectCard={(cardId, title) => changeHistory(cardId ? { cardId, title } : {})} onSessionExpired={onSessionExpired} onAccessLost={onAccessLost} />}
    {editor && <CardEditor key={editor.card?.id ?? editor.draftId} draft={editor.draft} card={editor.card ? { ...editor.card, allowed_actions: columns.flatMap(column => column.cards).find(card => card.id === editor.card!.id)?.allowed_actions } : undefined} columnId={editor.columnId} columns={columns} people={people} createIn={createIn} userId={userId} pending={editorPending || loading || locked} saveDisabled={blocked || viewer || !!editor.card && !columns.some(column => column.cards.some(card => card.id === editor.card!.id))} error={editor.card && !columns.some(column => column.cards.some(card => card.id === editor.card!.id)) ? 'This card was removed. Copy any text you need, then cancel this edit.' : editor.failed ? error : undefined} onReload={reload} onSave={saveCard} onClose={() => changeEditor(null)} />}
    {move && <MoveCard card={move.card} columnId={move.columnId} columns={columns} pending={isPending(move.card.id)} error={error} onMove={(column, position) => moveCard(move.card, column, position)} onClose={() => changeMove(null)} />}
  </>;
}
