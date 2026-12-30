"use client";

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BoardApiError, loadBoard, type BoardPerson, type BoardSummary } from '@/lib/board-api';
import { deleteBoard, leaveBoard, transferOwnership, acceptOwnership } from '@/lib/sharing-api';

export function BoardSettings({ board, userId, onClose, onChanged, onSessionExpired, onAccessLost }: {
  board: BoardSummary; userId?: number;
  onClose: () => void;
  onChanged: (removed: boolean, accepted?: boolean) => void;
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
  const [action, setAction] = useState<'delete' | 'leave' | 'transfer' | 'accept' | null>(null);
  const [typedName, setTypedName] = useState('');
  const [nominated, setNominated] = useState(false);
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
      setNominated(state.pending_owner_id != null && state.pending_owner_id === userId); setPeople(state.people ?? []); setRevision(state.revision); setError('');
    }).catch(failure => {
      if (!active) return;
      if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
      if (failure instanceof BoardApiError && failure.status === 404) onAccessLost(board.id);
      setError('Could not load board settings. Reload settings to try again.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [board.id, userId, attempt, onSessionExpired, onAccessLost]);
  async function confirm() {
    if (!action || pending || loading) return;
    setPending(true); setError('');
    try {
      if (action === 'delete') await deleteBoard(board.id, revision, typedName);
      else if (action === 'leave') await leaveBoard(board.id);
      else if (action === 'accept') await acceptOwnership(board.id, revision);
      else await transferOwnership(board.id, Number(nextOwner), revision);
      if (mounted.current) onChanged(action === 'delete' || action === 'leave', action === 'accept');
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
    {board.role === 'member' || board.role === 'viewer' ? <>
      <p>Leaving removes your access and assignments. The owner can invite you again.</p>
      {!action && <button className="quiet-button" disabled={pending || loading || !!error} onClick={() => setAction('leave')}>Leave board</button>}
      {nominated && !action && <button className="quiet-button" disabled={pending || loading} onClick={() => setAction("accept")}>Accept ownership</button>}
    </> : <>
      <label htmlFor="new-board-owner">New owner</label>
      <select id="new-board-owner" disabled={pending || loading || !!action} value={nextOwner} onChange={event => setNextOwner(event.target.value)}>
        <option value="">Choose a current member</option>
        {people.filter(person => person.role === 'member').map(person => <option key={person.user_id} value={person.user_id}>{person.name}</option>)}
      </select>
      {!people.some(person => person.role === 'member') && !loading && <p>Invite a member before transferring ownership.</p>}
      <p>The nominated Member must accept. You remain Owner until then. After acceptance, you become a Member and pending invitation links are revoked.</p>
      {!action && <div className="settings-actions">
        <button className="quiet-button" disabled={pending || loading || !nextOwner || !!error} onClick={() => setAction('transfer')}>Transfer ownership</button>
        <button className="quiet-button" disabled={pending || loading || !!error} onClick={() => setAction('delete')}>Delete board</button>
      </div>}
    </>}
    {action && <div className="board-confirmation">
      <p>{action === 'delete' ? `Delete “${board.name}” and all its cards, history and shared access? This cannot be undone.`
        : action === 'leave' ? `Leave “${board.name}” and remove your assignments?`
        : action === 'accept' ? 'Accept ownership? The current Owner becomes a Member.' : `Ask ${people.find(person => person.user_id === Number(nextOwner))?.name} to accept ownership?`}</p>
      <label hidden={action !== "delete"}>Type the board name to confirm<input value={typedName} disabled={pending} onChange={event => setTypedName(event.target.value)} autoComplete="off" /></label>
      <button className="primary-button" disabled={pending || loading || !!error || action === "delete" && typedName !== board.name} onClick={() => void confirm()}>{pending ? 'Saving...' : action === 'delete' ? 'Confirm delete board' : action === 'leave' ? 'Confirm leave board' : action === 'accept' ? 'Confirm acceptance' : 'Confirm transfer'}</button>
      <button className="quiet-button" disabled={pending} onClick={() => setAction(null)}>Cancel action</button>
    </div>}
    {error && <><p role="alert">{error}</p><button className="quiet-button" disabled={pending || loading} onClick={() => { setLoading(true); setAction(null); setTypedName(''); setAttempt(value => value + 1); }}>Reload settings</button></>}
    <footer className="dialog-actions"><button className="quiet-button" disabled={pending} onClick={onClose}>Close settings</button></footer>
  </dialog>;
}
