"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { BoardView } from "./BoardView";
import { ShareDialog } from "./ShareDialog";
import { BoardSettings } from './BoardSettings';
import { BoardApiError, createBoard, listBoards, renameBoard, type BoardSummary } from "@/lib/board-api";
import type { ChatMemory } from "@/lib/chat-api";

function requestedBoard() { return new URLSearchParams(window.location.search).get("board"); }
function writeBoardURL(id: number, replace = false) {
  const url = new URL(window.location.href);
  url.searchParams.set("board", String(id));
  window.history[replace ? "replaceState" : "pushState"](null, "", url);
}

export function KanbanBoard({ username, userId, onSignOut, onSignOutEverywhere, signingOut = false, onSessionExpired }: {
  username?: string;
  userId?: number;
  onSignOut?: () => void;
  onSignOutEverywhere?: () => void;
  signingOut?: boolean;
  onSessionExpired?: () => void;
}) {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [requested, setRequested] = useState<string | null>(() => typeof window === "undefined" ? null : requestedBoard());
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [locks, setLocks] = useState({ request: false, draft: false, form: false, management: false });
  const lockRef = useRef(locks);
  const queued = useRef<{ requested: string | null } | null>(null);
  const mounted = useRef(false);
  const [mode, setMode] = useState<"create" | "rename" | null>(null);
  const [name, setName] = useState("");
  const [managementError, setManagementError] = useState("");
  const [chatMemory, setChatMemory] = useState<Record<number, ChatMemory>>({});
  const [sharing, setSharing] = useState(false);
  const [settings, setSettings] = useState(false);
  const [accessNotice, setAccessNotice] = useState("");
  const [navigationOpen, setNavigationOpen] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const formTrigger = useRef<HTMLElement | null>(null);
  const recoveryVersion = useRef(0);
  const inaccessible = useRef(new Set<number>());

  const onAccessLost = useCallback((id: number) => {
    const version = ++recoveryVersion.current;
    inaccessible.current.add(id);
    setSharing(false);
    setSettings(false);
    setChatMemory(previous => { const next = { ...previous }; delete next[id]; return next; });
    setBoards(previous => previous.filter(board => board.id !== id));
    queued.current = null;
    lockRef.current = { request: false, draft: false, form: false, management: false };
    setLocks(lockRef.current); setMode(null); setWaiting(false);
    setAccessNotice("Your access to this board has ended. Choose one of your available boards.");
    void listBoards().then(items => {
      if (!mounted.current || recoveryVersion.current !== version) return;
      const available = items.filter(board => board.id !== id);
      setBoards(available);
      if (available.length) { writeBoardURL(available[0].id, true); setRequested(String(available[0].id)); }
    }).catch(failure => { if (mounted.current && failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.(); });
  }, [onSessionExpired]);

  const changeLock = useCallback((kind: keyof typeof locks, value: boolean) => {
    lockRef.current = { ...lockRef.current, [kind]: value };
    setLocks(lockRef.current);
    if (!Object.values(lockRef.current).some(Boolean) && queued.current) {
      setRequested(queued.current.requested);
      queued.current = null;
      setWaiting(false);
    }
  }, []);
  const onPendingChange = useCallback((value: boolean) => changeLock("request", value), [changeLock]);
  const onDraftChange = useCallback((value: boolean) => changeLock("draft", value), [changeLock]);
  const onRevisionChange = useCallback((id: number, revision: number, role?: 'owner' | 'member' | 'viewer') => {
    setBoards(previous => previous.map(board => board.id === id ? { ...board, revision, ...(role ? { role } : {}) } : board));
  }, []);

  useEffect(() => {
    mounted.current = true;
    function navigate() {
      const requested = requestedBoard();
      if (Object.values(lockRef.current).some(Boolean)) { queued.current = { requested }; setWaiting(true); }
      else setRequested(requested);
    }
    window.addEventListener("popstate", navigate);
    return () => { mounted.current = false; window.removeEventListener("popstate", navigate); };
  }, []);
  useEffect(() => {
    let active = true;
    listBoards().then(items => {
      if (!active) return;
      setBoards(items);
      for (const board of items) inaccessible.current.delete(board.id);
      const requested = requestedBoard();
      const initial = items.find(board => (!board.role || board.role === "owner")) ?? items[0];
      if (requested === null && initial) { writeBoardURL(initial.id, true); setRequested(String(initial.id)); }
      else setRequested(requested);
      setListError("");
    }).catch(failure => {
      if (!active) return;
      if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
      setListError("Couldn't load your boards. Please try again.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [attempt, onSessionExpired]);
  useEffect(() => { if (mode) nameInput.current?.focus(); else formTrigger.current?.focus(); }, [mode]);
  useEffect(() => {
    const media = window.matchMedia?.('(min-width: 1000px)');
    if (!media) return;
    const resize = () => setNavigationOpen(media.matches);
    resize();
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);

  const selected = requested === null ? boards[0] : boards.find(board => String(board.id) === requested);
  const pickerLocked = signingOut || Object.values(locks).some(Boolean);
  function selectBoard(id: number) {
    if (Object.values(lockRef.current).some(Boolean)) return;
    recoveryVersion.current += 1;
    writeBoardURL(id);
    setRequested(String(id));
  }
  function openForm(next: "create" | "rename", trigger: HTMLElement) {
    if (Object.values(lockRef.current).some(Boolean)) return;
    formTrigger.current = trigger;
    setName(next === "rename" ? selected?.name ?? "" : "");
    setManagementError("");
    setMode(next);
    changeLock("form", true);
  }
  function closeForm() { setMode(null); changeLock("form", false); }
  function reloadList() { if (pickerLocked) return; setLoading(true); setAttempt(value => value + 1); }
  async function settingsChanged(removed: boolean, accepted = false) {
    setSettings(false); changeLock('form', false);
    if (!selected) return;
    if (removed) { onAccessLost(selected.id); return; }
    try {
      const latest = await listBoards();
      if (!mounted.current) return;
      setBoards(latest); setRefresh(value => value + 1);
      setAccessNotice(accepted ? 'You are now the Owner.' : 'Ownership transfer requested. The nominated Member must accept.');
    } catch { if (mounted.current) setListError('Could not refresh board roles. Reload the list.'); }
  }
  async function submitName(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || name.trim().length > 100 || lockRef.current.management || lockRef.current.request || lockRef.current.draft) return;
    changeLock("management", true);
    setManagementError("");
    try {
      const result = mode === "create" ? await createBoard(name.trim())
        : await renameBoard(selected!.id, name.trim(), selected!.revision);
      if (!mounted.current) return;
      setBoards(previous => mode === "create" ? [...previous, result] : previous.map(board => board.id === result.id ? result : board));
      if (mode === "create") {
        if (!queued.current) { writeBoardURL(result.id); setRequested(String(result.id)); }
      }
      else setRefresh(value => value + 1);
      closeForm();
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof BoardApiError && failure.status === 401) onSessionExpired?.();
      if (failure instanceof BoardApiError && failure.status === 409) {
        setManagementError("This board changed elsewhere. Review the latest board before renaming again.");
        try {
          const latest = await listBoards();
          if (!mounted.current) return;
          setBoards(latest);
        } catch (listFailure) {
          if (!mounted.current) return;
          if (listFailure instanceof BoardApiError && listFailure.status === 401) onSessionExpired?.();
        }
        setRefresh(value => value + 1);
      } else setManagementError(mode === "create" ? "Couldn't create the board. Your current board is unchanged; try again."
        : "Couldn't rename the board. Check the name and try again.");
    } finally { if (mounted.current) changeLock("management", false); }
  }

  return <div className="workspace workbench">
    <aside className="workbench-navigation" aria-label="Workspace navigation">
      <div className="workbench-brand"><svg viewBox="0 0 30 30" width="30" height="30" aria-hidden="true"><rect x="2" y="3" width="6" height="17" rx="1" fill="var(--gold)" /><rect x="12" y="3" width="6" height="24" rx="1" fill="var(--gold)" /><rect x="22" y="3" width="6" height="11" rx="1" fill="var(--gold)" /></svg><span>Kanban</span></div>
      <details open={navigationOpen} onToggle={event => setNavigationOpen(event.currentTarget.open)} className="workbench-projects">
        <summary aria-label="Board navigation">Boards <span className="navigation-count">{boards.length}</span></summary>
        <nav aria-label="Your boards">{boards.map(board => <button key={board.id} type="button" aria-label={`Open board ${board.name}`} aria-current={selected?.id === board.id ? 'page' : undefined} disabled={pickerLocked} onClick={() => selectBoard(board.id)}>
          <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><rect x="2" y="3" width="14" height="12" rx="2" fill="none" stroke="currentColor" /><path d="M7 3v12M12 3v12" stroke="currentColor" /></svg><span>{board.name}</span>{(board.role === 'member' || board.role === 'viewer') && <span className="navigation-shared">Shared</span>}
        </button>)}</nav>
      </details>
    </aside>
    <header className="workspace-bar">
      <div className="wordmark"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>Kanban<span className="wordmark-divider" /> <span className="workspace-name">My workspace</span></div>
      <div className="workspace-actions"><span className="workspace-badge"><span aria-hidden="true" />{username ?? "Demo workspace"}</span>
        {onSignOut && <button type="button" className="quiet-button" onClick={onSignOut} disabled={pickerLocked} title={locks.draft ? "Finish or discard your unsaved draft before signing out." : undefined}>{signingOut ? "Signing out..." : "Sign out"}</button>}
        {onSignOutEverywhere && <button type="button" className="quiet-button" onClick={onSignOutEverywhere} disabled={pickerLocked} title={locks.draft ? "Finish or discard your unsaved draft before signing out." : undefined}>Sign out everywhere</button>}
      </div>
    </header>
    <main className="workspace-content" id="main-board"><div className="board-shell">
      {loading || listError ? <div className="session-retry">
        {loading ? <p role="status">Loading your boards...</p> : <><p role="alert">{listError}</p><button className="primary-button" onClick={reloadList}>Try again</button></>}
      </div> : <>
        <div className="board-picker">
          <label htmlFor="board-picker">Board</label>
          <select id="board-picker" value={selected?.id ?? ""} disabled={pickerLocked} onChange={event => selectBoard(Number(event.target.value))}>
            {!selected && <option value="">Choose a board</option>}
            {boards.map(board => <option key={board.id} value={board.id}>{board.name}{board.role && board.role !== "owner" ? " (Shared)" : ""}</option>)}
          </select>
          <button className="quiet-button" type="button" disabled={pickerLocked} onClick={event => openForm("create", event.currentTarget)}>New board</button>
          {selected?.role !== "member" && selected?.role !== "viewer" && <button className="quiet-button" type="button" disabled={pickerLocked || !selected} onClick={event => openForm("rename", event.currentTarget)}>Rename board</button>}
          {selected && selected.role !== "member" && selected.role !== "viewer" && <button className="quiet-button" type="button" disabled={pickerLocked} onClick={() => { setSharing(true); changeLock("form", true); }}>Share board</button>}
          {selected && <button className="quiet-button" type="button" disabled={pickerLocked} onClick={() => { setSettings(true); changeLock('form', true); }}>Board settings</button>}
          {selected && <span className="board-role">{selected.role === "viewer" ? "Viewer" : selected.role === "member" ? "Member" : "Owner"}</span>}
          <button className="quiet-button" type="button" disabled={pickerLocked} onClick={reloadList}>Reload list</button>
        </div>
        {accessNotice && <p role="alert" className="board-switch-notice">{accessNotice}</p>}
        {sharing && selected && <ShareDialog key={selected.id} boardId={selected.id} name={selected.name} onSessionExpired={onSessionExpired}
          onClose={() => { setSharing(false); changeLock("form", false); setRefresh(value => value + 1); }} onAccessLost={onAccessLost} />}
        {settings && selected && <BoardSettings key={selected.id} userId={userId} board={selected} onSessionExpired={onSessionExpired} onAccessLost={onAccessLost}
          onClose={() => { setSettings(false); changeLock('form', false); }} onChanged={(removed, accepted) => void settingsChanged(removed, accepted)} />}
        {mode && <form className="board-name-form" aria-label={mode === "create" ? "Create board" : "Rename board"} onSubmit={submitName}>
          <label htmlFor="board-name">Board name</label>
          <input id="board-name" ref={nameInput} value={name} maxLength={100} required disabled={locks.management} onChange={event => setName(event.target.value)} onKeyDown={event => { if (event.key === "Escape" && !locks.management) { event.preventDefault(); closeForm(); } }} />
          <button className="primary-button" disabled={locks.management || !name.trim()}>{locks.management ? "Saving..." : mode === "create" ? "Create board" : "Save board name"}</button>
          <button type="button" className="quiet-button" disabled={locks.management} onClick={closeForm}>Cancel</button>
          {managementError && <p role="alert">{managementError}</p>}
        </form>}
        {waiting && <p role="status" className="board-switch-notice">{selected && chatMemory[selected.id]?.pendingProposal ? 'Open Board assistant to review or discard its proposal. Your board will switch afterward.' : 'Finish the current edit or wait for it to save. Your board will switch afterward.'}</p>}
        {selected ? <BoardView key={`${selected.id}:${refresh}`} boardId={selected.id} name={selected.name} userId={userId}
          locked={signingOut || !!mode || locks.management || sharing || settings} onSessionExpired={onSessionExpired} onAccessLost={onAccessLost}
          onPendingChange={onPendingChange} onDraftChange={onDraftChange} onRevisionChange={onRevisionChange}
          chatMemory={chatMemory[selected.id]} onChatMemoryChange={memory => setChatMemory(previous => inaccessible.current.has(selected.id) ? previous : { ...previous, [selected.id]: memory })} />
          : <div className="session-retry"><p role="alert">{boards.length ? "This board is unavailable. Choose another board or reload the list." : "You have no boards. Create a board to get started."}</p></div>}
      </>}
    </div></main>
  </div>;
}
