"use client";

import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { Card, Column } from "@/lib/board";
import type { BoardPerson } from '@/lib/board-api';
import { MAX_CARD_TITLE, MAX_CARD_DETAILS } from "@/lib/limits";

type CardEditorProps = {
  card?: Card;
  columnId: string;
  columns: Column[];
  onSave: (title: string, details: string, columnId: string, assigneeIds: number[]) => void;
  people?: BoardPerson[];
  onClose: () => void;
  pending?: boolean;
  error?: string;
  saveDisabled?: boolean;
  onReload?: () => void;
};

export function CardEditor({ card, columnId, columns, people = [], onSave, onClose, pending = false, saveDisabled = false, onReload, error }: CardEditorProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(card?.title ?? "");
  const [details, setDetails] = useState(card?.details ?? "");
  const [destination, setDestination] = useState(columnId);
  const [assigneeIds, setAssigneeIds] = useState(card?.assignee_ids ?? []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const trigger = document.activeElement as HTMLElement;
    dialog.showModal();
    titleRef.current!.focus();
    return () => {
      dialog.close();
      trigger.focus();
    };
  }, []);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (title.trim() && !pending && !saveDisabled) onSave(title.trim(), details.trim(), destination, assigneeIds.filter(id => people.some(person => person.user_id === id)));
  }

  return (
    <dialog ref={dialogRef} className="card-dialog" aria-labelledby="card-editor-heading" onCancel={(event) => { if (pending) event.preventDefault(); else onClose(); }}>
      <form onSubmit={handleSubmit}>
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">A little clarity goes a long way</p>
            <h2 id="card-editor-heading">{card ? "Edit card" : "New card"}</h2>
          </div>
          <button type="button" className="icon-button" onClick={onClose} disabled={pending} aria-label="Close card editor">&times;</button>
        </div>
        <label htmlFor="card-title">Title</label>
        <input ref={titleRef} id="card-title" maxLength={MAX_CARD_TITLE} disabled={pending} required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="What needs to get done?" />
        <label htmlFor="card-details">Details</label>
        <textarea id="card-details" maxLength={MAX_CARD_DETAILS} disabled={pending} rows={4} value={details} onChange={(event) => setDetails(event.target.value)} placeholder="Add a little context..." />
        <label htmlFor="card-column">Column</label>
        <select id="card-column" disabled={pending} value={destination} onChange={(event) => setDestination(event.target.value)}>
          {columns.map((column) => <option key={column.id} value={column.id}>{column.title}</option>)}
        </select>
        <fieldset className="assignee-picker" disabled={pending}>
          <legend>Assignees</legend>
          {people.length ? people.map(person => <label key={person.user_id} className="assignee-option">
            <input type="checkbox" checked={assigneeIds.includes(person.user_id)} onChange={event => setAssigneeIds(ids => event.target.checked ? [...ids, person.user_id] : ids.filter(id => id !== person.user_id))} />
            {person.name}{person.role === 'owner' ? ' (Owner)' : ''}
          </label>) : <p>No board members available. Reload the board to refresh the list.</p>}
          {assigneeIds.some(id => !people.some(person => person.user_id === id)) && <p>Someone previously assigned is no longer on this board. Saving will remove that assignment.</p>}
        </fieldset>
        {error && <p role="alert" className="auth-error">{error}</p>}
        {error && onReload && <button type="button" className="quiet-button" disabled={pending} onClick={onReload}>Reload board</button>}
        <div className="dialog-actions">
          <button type="button" className="quiet-button" onClick={onClose} disabled={pending}>Cancel</button>
          <button type="submit" className="primary-button" disabled={pending || saveDisabled || !title.trim()}>{pending ? "Saving..." : card ? "Save changes" : "Create card"}</button>
        </div>
      </form>
    </dialog>
  );
}
