"use client";
import { useLayoutEffect, useRef, useState } from 'react';
import type { Card, Column } from '@/lib/board';

export function MoveCard({ card, columns, columnId, pending, error, onMove, onClose }: {
  card: Card; columns: Column[]; columnId: string; pending: boolean; error: string;
  onMove: (columnId: string, position: number) => Promise<void>; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState(columnId);
  const [position, setPosition] = useState('bottom');
  useLayoutEffect(() => { const node = dialog.current!; const trigger = document.activeElement as HTMLElement; node.showModal(); return () => { node.close(); if (trigger.isConnected) trigger.focus(); }; }, []);
  const options = columns.find(column => column.id === target)!.cards.filter(item => item.id !== card.id);
  return <dialog ref={dialog} className="card-dialog" aria-labelledby="move-heading" onCancel={event => { event.preventDefault(); if (!pending) onClose(); }}><form onSubmit={event => { event.preventDefault(); const index = position === 'top' ? 0 : position === 'bottom' ? options.length : options.findIndex(item => item.id === position); void onMove(target, Math.max(0, index)); }}>
    <h2 id="move-heading">Move card</h2><p>{card.title}</p>
    <label htmlFor="move-column">Destination column</label><select id="move-column" disabled={pending} value={target} onChange={event => { setTarget(event.target.value); setPosition('bottom'); }}>{columns.map(column => <option disabled={card.allowed_actions?.move_to?.[column.id]?.allowed === false} key={column.id} value={column.id}>{column.title}</option>)}</select>
    {card.allowed_actions?.move_to?.[target]?.reason && <p>{card.allowed_actions.move_to[target].reason}</p>}
    <label htmlFor="move-position">Position</label><select id="move-position" disabled={pending} value={position} onChange={event => setPosition(event.target.value)}><option value="top">At the top</option><option value="bottom">At the bottom</option>{options.map(item => <option key={item.id} value={item.id}>Before {item.title}</option>)}</select>
    {error && <p role="alert">{error}</p>}
    <div className="dialog-actions"><button type="button" className="quiet-button" disabled={pending} onClick={onClose}>Cancel</button><button className="primary-button" disabled={pending || card.allowed_actions?.move_to?.[target]?.allowed === false}>Move card</button></div>
  </form></dialog>;
}
