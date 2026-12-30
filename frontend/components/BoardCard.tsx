"use client";
import type { ReactNode } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import type { Card, Column } from '@/lib/board';
import type { BoardPerson } from '@/lib/board-api';

export function BoardColumn({ column, children, selected }: { column: Column; children: ReactNode; selected: boolean }) {
  const { setNodeRef } = useDroppable({ id: `column:${column.id}`, data: { columnId: column.id } });
  return <section ref={setNodeRef} data-column={column.id} data-selected={selected} className="column" aria-label={`${column.title} column`}>{children}</section>;
}
export function BoardCard({ card, columnId, people, pending, disabled, insertion, onEdit, onMove, onHistory, onDelete }: {
  card: Card; columnId: string; people: BoardPerson[]; pending: boolean; disabled: boolean; insertion: boolean;
  onEdit: () => void; onMove: () => void; onHistory: () => void; onDelete: () => void;
}) {
  const actions = card.allowed_actions;
  const canMove = !actions?.move_to || Object.values(actions.move_to).some(value => value.allowed);
  const canEdit = actions?.update_card?.allowed !== false;
  const canAssign = !actions?.assign || [...Object.values(actions.assign), ...Object.values(actions.unassign ?? {})].some(value => value.allowed);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: `card:${card.id}`, data: { columnId, cardId: card.id, title: card.title }, disabled: pending || disabled || !canMove });
  return <article ref={setNodeRef} aria-label={card.title} aria-busy={pending} className={`card${isDragging ? ' card-dragging' : ''}${insertion ? ' insert-before' : ''}`} style={{ transform: transform ? `translate3d(${transform.x}px,${transform.y}px,0)` : undefined, transition }}>
    <div className="card-topline"><h3><button className="card-title" disabled={pending || disabled || (!canEdit && !canAssign)} title={actions?.update_card?.reason ?? undefined} aria-label={`Edit ${card.title}`} onClick={onEdit}>{card.title}</button></h3>
      <button ref={setActivatorNodeRef} className="drag-handle" disabled={pending || disabled || !canMove} {...attributes} {...listeners} aria-label={`Drag ${card.title}`} title={canMove ? 'Drag or press Space to move' : actions?.move_to?.[columnId]?.reason ?? undefined}><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3h1M10 3h1M5 8h1M10 8h1M5 13h1M10 13h1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></button>
    </div>
    {card.details && <p className="card-details">{card.details}</p>}
    {!!card.assignee_ids?.length && <div className="card-assignees">{card.assignee_ids.map(id => {
      const name = people.find(person => person.user_id === id)?.name ?? 'Former member';
      return <span className="assignee-initials" key={id} aria-label={`Assigned to ${name}`} title={name}>{name.split(/\s+/).map(part => Array.from(part)[0]).slice(0, 2).join('').toUpperCase()}</span>;
    })}</div>}
    <div className="card-footer"><button className="text-button" disabled={pending || disabled || !canMove} title={actions?.move_to?.[columnId]?.reason ?? undefined} aria-label={`Move ${card.title}`} onClick={onMove}>Move to</button><button className="text-button" disabled={pending || disabled} aria-label={`View history for ${card.title}`} onClick={onHistory}>History</button><button className="text-button delete-button" disabled={pending || disabled || actions?.delete_card?.allowed === false} title={actions?.delete_card?.reason ?? undefined} aria-label={`Delete ${card.title}`} onClick={onDelete}>Delete</button></div>
    {pending && <span className="card-saving">Saving...</span>}
  </article>;
}
