"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { Card, Column } from "@/lib/board";
import type { BoardPerson } from '@/lib/board-api';
import type { Permission } from '@/lib/board';
import { MAX_CARD_TITLE, MAX_CARD_DETAILS } from "@/lib/limits";

type CardEditorProps = {
  card?: Card;
  columnId: string;
  columns: Column[];
  onSave: (title: string, details: string, columnId: string, assigneeIds: number[]) => void;
  people?: BoardPerson[];
  createIn?: Record<string, Permission>;
  userId?: number;
  onClose: () => void;
  pending?: boolean;
  error?: string;
  saveDisabled?: boolean;
  onReload?: () => void;
  draft?: { title: string; details: string; columnId: string; assigneeIds: number[] };
};

export function CardEditor({ card, columnId, columns, people = [], createIn, userId, onSave, onClose, pending = false, saveDisabled = false, onReload, error, draft }: CardEditorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(draft?.title ?? card?.title ?? "");
  const [details, setDetails] = useState(draft?.details ?? card?.details ?? "");
  const [destination, setDestination] = useState(draft?.columnId ?? columnId);
  const [assigneeIds, setAssigneeIds] = useState(draft?.assigneeIds ?? card?.assignee_ids ?? []);
  const canEdit = card?.allowed_actions?.update_card?.allowed !== false;
  const destinations = card?.allowed_actions?.move_to ?? createIn;
  const destinationAllowed = !!card && destination === columnId || destinations?.[destination]?.allowed !== false;
  const assignable = people.filter(person => person.role !== 'viewer');
  const assignmentPermission = (id: number) => {
    const removing = assigneeIds.includes(id);
    if (!removing && assigneeIds.length >= 5) return 'A card can have at most 5 assignees';
    if (!card && id === userId && !removing && assigneeIds.length) return 'Self-assignment requires an unassigned card';
    return card?.allowed_actions?.[removing ? 'unassign' : 'assign']?.[String(id)]?.reason ?? null;
  };
  const [original] = useState(() => ({ title: card?.title ?? '', details: card?.details ?? '', columnId, assignees: [...(card?.assignee_ids ?? [])].sort().join(',') }));
  const dirty = title !== original.title || details !== original.details || destination !== original.columnId || [...assigneeIds].sort().join(',') !== original.assignees;
  const [discard, setDiscard] = useState(false);
  const keepEditing = useRef<HTMLButtonElement>(null);
  function close() { if (pending) return; if (dirty) setDiscard(true); else onClose(); }
  useEffect(() => { if (discard) keepEditing.current?.focus(); }, [discard]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const trigger = document.activeElement as HTMLElement;
    dialog.showModal();
    titleRef.current!.focus();
    return () => {
      dialog.close();
      if (trigger.isConnected && !trigger.matches(':disabled')) trigger.focus();
      else document.querySelector<HTMLElement>('[aria-label="Kanban columns"]')?.focus();
    };
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim() && !pending && !saveDisabled && destinationAllowed) onSave(title, details, destination, assigneeIds.filter(id => assignable.some(person => person.user_id === id)));
  }

  return (
    <dialog ref={dialogRef} className="card-dialog" aria-labelledby="card-editor-heading" onCancel={(event) => { event.preventDefault(); if (discard) setDiscard(false); else close(); }}>
      <form onSubmit={handleSubmit} inert={discard}>
        <div className="dialog-heading">
          <div>
            <h2 id="card-editor-heading">{card ? "Edit card" : "New card"}</h2>
          </div>
          <button type="button" className="icon-button" onClick={close} disabled={pending} aria-label="Close card editor">&times;</button>
        </div>
        <label htmlFor="card-title">Title</label>
        <input ref={titleRef} id="card-title" maxLength={MAX_CARD_TITLE} disabled={pending || !canEdit} required value={title} onChange={(event) => setTitle(event.target.value)} />
        <label htmlFor="card-details">Details</label>
        <textarea id="card-details" maxLength={MAX_CARD_DETAILS} disabled={pending || !canEdit} rows={4} value={details} onChange={(event) => setDetails(event.target.value)} />
        {!canEdit && <p>{card?.allowed_actions?.update_card?.reason}</p>}
        <label htmlFor="card-column">Column</label>
        <select id="card-column" disabled={pending} value={destination} onChange={(event) => setDestination(event.target.value)}>
          {columns.map((column) => <option disabled={destinations?.[column.id]?.allowed === false} key={column.id} value={column.id}>{column.title}</option>)}
        </select>
        {!destinationAllowed && destinations?.[destination]?.reason && <p>{destinations[destination].reason}</p>}
        <fieldset className="assignee-picker" disabled={pending}>
          <legend>Assignees</legend>
          {assignable.length ? assignable.map(person => <label key={person.user_id} className="assignee-option" title={assignmentPermission(person.user_id) ?? undefined}>
            <input type="checkbox" disabled={!!assignmentPermission(person.user_id)} checked={assigneeIds.includes(person.user_id)} onChange={event => setAssigneeIds(ids => event.target.checked ? [...ids, person.user_id] : ids.filter(id => id !== person.user_id))} />
            {person.name}{person.role === 'owner' ? ' (Owner)' : ''}
            {assignmentPermission(person.user_id) && <small>{assignmentPermission(person.user_id)}</small>}
          </label>) : <p>No board members available. Reload the board to refresh the list.</p>}
          {assigneeIds.some(id => !people.some(person => person.user_id === id)) && <p>Someone previously assigned is no longer on this board. Saving will remove that assignment.</p>}
        </fieldset>
        {error && <p role="alert" className="auth-error">{error}</p>}
        {error && onReload && <button type="button" className="quiet-button" disabled={pending} onClick={onReload}>Reload board</button>}
        <div className="dialog-actions">
          <button type="button" className="quiet-button" onClick={close} disabled={pending}>Cancel</button>
          <button type="submit" className="primary-button" disabled={pending || saveDisabled || !title.trim() || !destinationAllowed}>{pending ? "Saving..." : card ? "Save changes" : "Create card"}</button>
        </div>
      </form>
      {discard && <div role="alertdialog" aria-modal="true" aria-labelledby="discard-title" className="discard-confirm"><h3 id="discard-title">Discard unsaved changes?</h3><p>Your draft will be lost.</p><button ref={keepEditing} className="primary-button" onClick={() => { setDiscard(false); titleRef.current?.focus(); }}>Keep editing</button><button className="quiet-button" onClick={onClose}>Discard changes</button></div>}
    </dialog>
  );
}
