"use client";

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BoardApiError, loadBoard, type BoardPerson, type BoardSummary } from '@/lib/board-api';
import { deleteBoard, leaveBoard, transferOwnership } from '@/lib/sharing-api';

export function BoardSettings({ board, onClose, onChanged, onSessionExpired, onAccessLost }: {
  board: BoardSummary;
  onClose: () => void;
  onChanged: (removed: boolean) => void;
  onSessionExpired?: () => void;
  onAccessLost: (id: number) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const mounted = useRef(false);
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(board.revision);
  const [people, setPeople] = useState<BoardPerson[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [action, setAction] = useState<'delete' | 'leave' | 'transfer' | null>(null);
  const [nextOwner, setNextOwner] = useState('');
  useLayoutEffect(() => {
    mounted.current = true;
    const trigger = document.activeElement as HTMLElement;
    const element = dialog.current!;
    element.showModal();
    return () => { mounted.current = false; element.close(); queueMicrotask(() => trigger.focus()); };
  }, []);
  useEffect(() => {
    let active = true;
    loadBoard(board.id).then(state => {
      if (!active) return;
      setPeople(state.people ?? []); setRevision(state.revision); setError('');
    }).catch(failure => {
      if (!active) return;
      if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
      if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(board.id);
      setError('Could not load board settings. Reload settings to try again.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [board.id, attempt, onSessionExpired, onAccessLost]);
  async function confirm() {
    if (!action || pending || loading) return;
    setPending(true); setError('');
    try {
      if (action === 'delete') await deleteBoard(board.id, revision);
      else if (action === 'leave') await leaveBoard(board.id);
      else await transferOwnership(board.id, Number(nextOwner), revision);
      if (mounted.current) onChanged(action !== 'transfer');
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
      if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(board.id);
      setError(failure instanceof BoardApiError && failure.status === 409 ? 'The board changed. Reload settings and confirm again.'
        : failure instanceof BoardApiError && failure.status === 403 ? 'Your role changed. Close settings and reload the board list.'
        : 'Could not complete this action. Check your access and try again.');
    } finally { if (mounted.current) setPending(false); }
  }
  return <dialog ref={dialog} className="card-dialog board-settings" aria-labelledby="board-settings-title" onCancel={event => { if (pending) event.preventDefault(); else onClose(); }}>
    <h2 id="board-settings-title">Settings for {board.name}</h2>
    {loading && <p role="status">Loading board settings...</p>}
    {board.role === 'member' ? <>
      <p>Leaving removes your access and assignments. The owner can invite you again.</p>
      {!action && <button className="quiet-button" disabled={pending || loading || !!error} onClick={() => setAction('leave')}>Leave board</button>}
    </> : <>
      <label htmlFor="new-board-owner">New owner</label>
      <select id="new-board-owner" disabled={pending || loading || !!action} value={nextOwner} onChange={event => setNextOwner(event.target.value)}>
        <option value="">Choose a current member</option>
        {people.filter(person => person.role === 'member').map(person => <option key={person.user_id} value={person.user_id}>{person.name}</option>)}
      </select>
      {!people.some(person => person.role === 'member') && !loading && <p>Invite a member before transferring ownership.</p>}
      <p>After a transfer, you remain a member. Pending invitation links are revoked.</p>
      {!action && <div className="settings-actions">
        <button className="quiet-button" disabled={pending || loading || !nextOwner || !!error} onClick={() => setAction('transfer')}>Transfer ownership</button>
        <button className="quiet-button" disabled={pending || loading || !!error} onClick={() => setAction('delete')}>Delete board</button>
      </div>}
    </>}
    {action && <div className="board-confirmation">
      <p>{action === 'delete' ? `Delete “${board.name}” and all its cards, history and shared access? This cannot be undone.`
        : action === 'leave' ? `Leave “${board.name}” and remove your assignments?`
        : `Make ${people.find(person => person.user_id === Number(nextOwner))?.name} the owner? You will become a member.`}</p>
      <button className="primary-button" disabled={pending || loading || !!error} onClick={() => void confirm()}>{pending ? 'Saving...' : action === 'delete' ? 'Confirm delete board' : action === 'leave' ? 'Confirm leave board' : 'Confirm transfer'}</button>
      <button className="quiet-button" disabled={pending} onClick={() => setAction(null)}>Cancel action</button>
    </div>}
    {error && <><p role="alert">{error}</p><button className="quiet-button" disabled={pending || loading} onClick={() => { setLoading(true); setAction(null); setAttempt(value => value + 1); }}>Reload settings</button></>}
    <footer className="dialog-actions"><button className="quiet-button" disabled={pending} onClick={onClose}>Close settings</button></footer>
  </dialog>;
}
