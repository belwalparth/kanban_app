"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { HistoryPanel } from './HistoryPanel';
import { CardEditor } from "@/components/CardEditor";
import { ColumnTitle } from "@/components/ColumnTitle";
import { ChatSidebar } from "@/components/ChatSidebar";
import { useBoard } from "@/lib/use-board";
import type { ChatMemory, ChatMessage } from "@/lib/chat-api";
import {
  addCardToColumn, createCard, deleteCardFromColumn, editCardInColumn,
  moveCardBetweenColumns, renameColumnTitle, type Card,
} from "@/lib/board";

export function BoardView({ boardId, name, userId, locked, onSessionExpired, onPendingChange, onDraftChange, onRevisionChange, onAccessLost, chatMemory, onChatMemoryChange }: {
  boardId: number;
  name: string;
  userId?: number;
  locked: boolean;
  onSessionExpired?: () => void;
  onPendingChange: (pending: boolean) => void;
  onDraftChange: (dirty: boolean) => void;
  onRevisionChange: (id: number, revision: number) => void;
  onAccessLost: (id: number) => void;
  chatMemory?: ChatMemory;
  onChatMemoryChange: (memory: ChatMemory) => void;
}) {
  const [draggedCard, setDraggedCard] = useState<{ cardId: string; sourceColumnId: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ columnId: string; card?: Card; draftId?: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assigneeFilter, setAssigneeFilter] = useState('all');
  const [history, setHistory] = useState<{ cardId?: string; title?: string } | null>(null);
  const [deletedNotice, setDeletedNotice] = useState<{ text: string; groupId: string; label?: string } | null>(null);
  const historyOpen = useRef(false);
  const editorOpen = useRef(false);
  const dirtyColumns = useRef(new Set<string>());
  useLayoutEffect(() => () => {
    editorOpen.current = false;
    historyOpen.current = false;
    dirtyColumns.current.clear();
    onDraftChange(false);
    onPendingChange(false);
  }, [onDraftChange, onPendingChange]);
  const canRefresh = useCallback(() => !locked && !editorOpen.current && !historyOpen.current && dirtyColumns.current.size === 0, [locked]);
  const { state, loading, saving, chatting, blocked, error, save, reload, chat, finishChat, operate, undo, redo, undoState, lastChangeGroup, reloadHistory } = useBoard(onSessionExpired, boardId, onPendingChange, onRevisionChange, onAccessLost, canRefresh);
  const onColumnDraftChange = useCallback((id: string, dirty: boolean) => {
    if (dirty) dirtyColumns.current.add(id); else dirtyColumns.current.delete(id);
    onDraftChange(editorOpen.current || historyOpen.current || dirtyColumns.current.size > 0);
  }, [onDraftChange]);
  function changeEditor(next: typeof editor) {
    editorOpen.current = next !== null;
    setEditor(next && !next.card ? { ...next, draftId: next.draftId ?? createCard().id } : next);
    onDraftChange(editorOpen.current || historyOpen.current || dirtyColumns.current.size > 0);
  }
  function changeHistory(next: typeof history) {
    historyOpen.current = next !== null;
    setHistory(next);
    onDraftChange(editorOpen.current || historyOpen.current || dirtyColumns.current.size > 0);
  }
  const columns = state?.board.columns ?? [];
  const people = state?.people ?? [];
  function matchesAssignee(card: Card) {
    const ids = card.assignee_ids ?? [];
    return assigneeFilter === 'all' || (assigneeFilter === 'unassigned' ? ids.length === 0 : ids.includes(assigneeFilter === 'me' ? userId ?? -1 : Number(assigneeFilter)));
  }
  const busy = saving || chatting || loading || blocked || locked;
  const revert = useCallback(async (action: 'undo' | 'redo', groupId?: string) => {
    if (busy || editorOpen.current) return;
    const target = groupId ?? undoState?.[action]?.group_id;
    if (!target) return;
    if (await (action === 'undo' ? undo(target) : redo(target)) === 'saved') setAnnouncement(action === 'undo' ? 'Change undone.' : 'Change redone.');
  }, [busy, undoState, undo, redo]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z' || event.defaultPrevented || busy || editorOpen.current) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input,textarea,select,[role="textbox"],[contenteditable]:not([contenteditable="false"])')) return;
      const action = event.shiftKey ? 'redo' : 'undo';
      if (!undoState?.[action]) return;
      event.preventDefault(); void revert(action);
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, [busy, revert, undoState]);
  const totalCards = columns.reduce((sum, column) => sum + column.cards.length, 0);
  const completedCards = columns.find((column) => column.id === "done")?.cards.length ?? 0;
  const progress = totalCards ? Math.round(completedCards / totalCards * 100) : 0;

  function endDrag() {
    setDraggedCard(null);
    setDropTarget(null);
  }

  function handleDragStart(event: DragEvent<HTMLElement>, cardId: string, sourceColumnId: string) {
    event.dataTransfer.setData("text/plain", cardId);
    event.dataTransfer.effectAllowed = "move";
    setDraggedCard({ cardId, sourceColumnId });
  }

  async function handleDrop(targetColumnId: string) {
    if (draggedCard && !busy && draggedCard.sourceColumnId !== targetColumnId) {
      const moved = moveCardBetweenColumns(columns, draggedCard.sourceColumnId, targetColumnId, draggedCard.cardId);
      if (await save(moved) === "saved") setAnnouncement(`Card moved to ${columns.find((column) => column.id === targetColumnId)!.title}.`);
    }
    endDrag();
  }

  async function saveCard(title: string, details: string, targetColumnId: string, assigneeIds: number[]) {
    if (!editor) return;
    const { card } = editor;
    const currentColumn = card ? columns.find(column => column.cards.some(current => current.id === card.id)) : undefined;
    if (card && !currentColumn) return;
    const result = await save(card
      ? moveCardBetweenColumns(editCardInColumn(columns, currentColumn!.id, card.id, { title, details, assignee_ids: assigneeIds }), currentColumn!.id, targetColumnId, card.id)
      : addCardToColumn(columns, targetColumnId, title, details, editor.draftId, assigneeIds));
    if (result === "saved") setAnnouncement(`${title} ${card ? "updated" : "created"}.`);
    if (result === "saved") changeEditor(null);
  }
  async function sendChat(message: string, messages: ChatMessage[]) {
    const previous = new Set(columns.flatMap(column => column.cards.map(card => card.id)));
    const result = await chat(message, messages);
    if (result.response?.updated && result.response.state.change_group_id) {
      const remaining = new Set(result.response.state.board.columns.flatMap(column => column.cards.map(card => card.id)));
      const deleted = [...previous].filter(id => !remaining.has(id)).length;
      if (deleted) setDeletedNotice({ text: `${deleted} ${deleted === 1 ? 'card' : 'cards'} deleted by the assistant.`, groupId: result.response.state.change_group_id, label: 'Undo assistant changes' });
    }
    return result;
  }

  if (!state) return <div className="session-retry">
    {loading ? <p role="status">Loading your board...</p> : <><p role="alert">{error}</p><button className="primary-button" onClick={reload}>Try again</button></>}
  </div>;

  return (
    <>
        {error && !editor && <div className="board-error"><p role="alert">{error}</p><button className="quiet-button" onClick={reload} disabled={saving || chatting || loading}>Reload board</button></div>}
        <div className="breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><span>{name}</span></div>
        <header className="board-header">
          <div className="board-header-copy">
            <p className="eyebrow">Small steps. Meaningful progress.</p>
            <h1>{name}<span className="heading-dot">.</span></h1>
            <p className="board-subtitle">A little structure for your next big idea.</p>
          </div>
          <div className="progress-summary">
            <div className="progress-label"><span>Project progress</span><strong>{progress}%</strong></div>
            <div role="progressbar" aria-label="Project progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="progress-track"><span style={{ width: `${progress}%` }} /></div>
            <p>{completedCards} of {totalCards} cards complete</p>
          </div>
        </header>

        <div className="board-toolbar">
          <div className="board-view"><span className="board-view-icon" aria-hidden="true"><i /><i /><i /></span>Board view<span className="total-count" aria-label={`${totalCards} cards on this board`}>{totalCards}</span></div>
          <div className="board-history-actions"><button className="quiet-button" disabled={busy || !!editor || !undoState?.undo} title="Undo (Ctrl/Cmd+Z)" onClick={() => void revert('undo')}>Undo</button><button className="quiet-button" disabled={busy || !!editor || !undoState?.redo} title="Redo (Shift+Ctrl/Cmd+Z)" onClick={() => void revert('redo')}>Redo</button><button id="board-history-button" className="quiet-button" disabled={busy || !!editor} onClick={() => changeHistory({})}>Board history</button></div>
          <label className="assignee-filter">Assignee
            <select aria-label="Filter by assignee" value={assigneeFilter} onChange={event => setAssigneeFilter(event.target.value)}>
              <option value="all">All cards</option>
              <option value="me">Assigned to me</option>
              <option value="unassigned">Unassigned</option>
              {people.map(person => <option key={person.user_id} value={person.user_id}>{person.name}</option>)}
            </select>
          </label>
          <button type="button" className="assistant-launcher" aria-haspopup="dialog" aria-expanded={assistantOpen} aria-controls="assistant-dialog" onClick={() => setAssistantOpen(true)} disabled={!!editor || locked}>
            <span aria-hidden="true">+</span>{chatting ? "Assistant working..." : "Board assistant"}
          </button>
        </div>
        {undoState?.error && <p role="alert">{undoState.error} <button className="quiet-button" onClick={reloadHistory}>Reload history</button></p>}
        {deletedNotice && deletedNotice.groupId === state.change_group_id && <div className="undo-notice" aria-live="polite">{deletedNotice.text} <button className="quiet-button" disabled={busy} onClick={() => void revert('undo', deletedNotice.groupId)}>{deletedNotice.label ?? 'Undo deletion'}</button></div>}

        <div className="board-scroll" role="region" aria-label="Kanban columns" tabIndex={0}>
          <div className="board-grid">
            {columns.map((column, index) => (
              <section key={column.id} data-column={column.id} className={`column${dropTarget === column.id ? " column-drop-ready" : ""}`} aria-label={`${column.title} column`}
                onDragOver={(event) => { event.preventDefault(); if (draggedCard) setDropTarget(column.id); }}
                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(null); }}
                onDrop={(event) => { event.preventDefault(); void handleDrop(column.id); }}>
                <div className="column-header">
                  <span className="column-dot" aria-hidden="true" />
                  <ColumnTitle key={column.id} columnId={column.id} title={column.title} disabled={busy} onEditingChange={onColumnDraftChange}
                    onRename={async (title) => await save(renameColumnTitle(columns, column.id, title)) === "saved"} />
                  <span className="card-count" aria-label={`${column.cards.filter(matchesAssignee).length} cards`}>{column.cards.filter(matchesAssignee).length}</span>
                </div>
                <div className="column-rule" />
                <div className="card-list">
                  {column.cards.filter(matchesAssignee).map((card) => (
                    <article key={card.id} aria-label={card.title} className={`card${draggedCard?.cardId === card.id ? " card-dragging" : ""}`} draggable={!editor && !busy}
                      onDragStart={(event) => handleDragStart(event, card.id, column.id)} onDragEnd={endDrag}>
                      <div className="card-topline"><span className="card-label">TASK</span><span className="drag-handle" aria-hidden="true">⠿</span></div>
                      <h3>{card.title}</h3>
                      <p className="card-details">{card.details || "No details yet."}</p>
                      {!!card.assignee_ids?.length && <div className="card-assignees">{card.assignee_ids.map(id => {
                        const name = people.find(person => person.user_id === id)?.name ?? 'Former member';
                        return <span className="assignee-initials" key={id} aria-label={`Assigned to ${name}`} title={name}>{name.split(/\s+/).map(part => Array.from(part)[0]).slice(0, 2).join('').toUpperCase()}</span>;
                      })}</div>}
                      <div className="card-footer">
                        <button type="button" className="edit-button" disabled={busy} aria-label={`Edit ${card.title}`} onClick={() => changeEditor({ columnId: column.id, card })}>Edit card<span aria-hidden="true"> ↗</span></button>
                        <button type="button" className="quiet-button card-history-button" disabled={busy} aria-label={`View history for ${card.title}`} onClick={() => changeHistory({ cardId: card.id, title: card.title })}>History</button>
                        <button type="button" className="delete-button" disabled={busy} aria-label={`Delete ${card.title}`} onClick={async () => { if (await save(deleteCardFromColumn(columns, column.id, card.id)) === "saved") { setAnnouncement(`${card.title} deleted.`); if (lastChangeGroup.current) setDeletedNotice({ text: `${card.title} deleted.`, groupId: lastChangeGroup.current }); } }}>Delete</button>
                      </div>
                    </article>
                  ))}
                  {!column.cards.some(matchesAssignee) && <div className="empty-state">{assigneeFilter === 'all' ? <>A little breathing room.<span>Drop a card here to keep things moving.</span></> : 'No matching cards.'}</div>}
                </div>
                <button type="button" className="add-card-button" disabled={busy} aria-label={`Add card to ${column.title}`} onClick={() => changeEditor({ columnId: column.id })}><span aria-hidden="true">+</span>Add card</button>
                <span className="column-number" aria-hidden="true">0{index + 1}</span>
              </section>
            ))}
          </div>
        </div>
        <footer className="board-note"><span className="note-dot" aria-hidden="true" /><p role="status">{chatting ? "AI request in progress..." : saving ? "Saving changes..." : loading ? "Loading your board..." : error ? "Some changes were not saved." : "Your board is saved."}</p></footer>
      <ChatSidebar open={assistantOpen} onClose={() => setAssistantOpen(false)} pending={chatting} disabled={saving || loading || blocked || locked || !!editor} onSend={sendChat} onSettled={finishChat} initialMemory={chatMemory} onMemoryChange={onChatMemoryChange} />
      <p aria-live="polite" className="sr-only">{announcement}</p>
      {history && <HistoryPanel boardId={boardId} revision={state.revision} cardId={history.cardId} cardTitle={history.title} columns={columns} people={people}
        pending={saving || chatting || loading || locked} blocked={blocked} error={error} undoState={undoState}
        onUndo={() => void revert('undo')} onRedo={() => void revert('redo')} onReloadBoard={reload}
        onRestore={async card => await operate([{ type: 'restore_card', id: card.id, expected_version: card.version }]) === 'saved'}
        onClose={() => changeHistory(null)} onSelectCard={(cardId, title) => changeHistory(cardId ? { cardId, title } : {})}
        onSessionExpired={onSessionExpired} onAccessLost={onAccessLost} />}
      {editor && <CardEditor card={editor.card} columnId={editor.columnId} columns={columns} people={people} pending={saving || chatting || loading || locked}
        saveDisabled={blocked || !!editor.card && !columns.some(column => column.cards.some(card => card.id === editor.card!.id))}
        error={editor.card && !columns.some(column => column.cards.some(card => card.id === editor.card!.id)) ? "This card was removed. Copy any text you need, then cancel this edit." : error}
        onReload={reload} onSave={saveCard} onClose={() => changeEditor(null)} />}
    </>
  );
}
