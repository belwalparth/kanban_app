"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { ChatMemory, ChatMessage, ChatResult } from "@/lib/chat-api";

export function ChatSidebar({ open, onClose, pending, disabled, revision, onSend, onConfirm, onProposalChange, onSettled, initialMemory, onMemoryChange }: {
  open: boolean;
  onClose: () => void;
  pending: boolean;
  disabled: boolean;
  revision: number;
  onSend: (message: string, history: ChatMessage[]) => Promise<ChatResult>;
  onConfirm: (token: string) => Promise<ChatResult>;
  onProposalChange: (present: boolean) => void;
  onSettled: () => void;
  initialMemory?: ChatMemory;
  onMemoryChange?: (memory: ChatMemory) => void;
}) {
  const [memory, setMemory] = useState<ChatMemory>(initialMemory ?? { history: [], draft: "", error: "", notice: "" });
  const { history, draft, error, notice, pendingProposal: review } = memory;
  const stale = !!review && review.proposal.revision !== revision;
  const reviewing = !!review;
  const deletions = review?.proposal.changes.filter(change => change.destructive).length ?? 0;
  const initialProposal = useRef(!!initialMemory?.pendingProposal);
  useLayoutEffect(() => { onProposalChange(initialProposal.current); return () => onProposalChange(false); }, [onProposalChange]);
  function updateMemory(change: Partial<ChatMemory>) {
    const next = { ...memory, ...change };
    setMemory(next);
    onMemoryChange?.(next);
    onProposalChange(!!next.pendingProposal);
  }
  const locked = useRef(false);
  const mounted = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const unavailable = useRef(disabled);
  useLayoutEffect(() => { unavailable.current = disabled; }, [disabled]);
  const focusComposer = useCallback(() => {
    if (unavailable.current) return;
    const heading = dialogRef.current?.querySelector<HTMLElement>('#proposal-heading');
    (heading ?? input.current)?.focus();
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    const trigger = document.activeElement as HTMLElement;
    focusComposer();
    return () => { if (trigger?.isConnected) trigger.focus(); };
  }, [open, focusComposer]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [history, pending, error]);
  useEffect(() => {
    if (!pending && open) focusComposer();
  }, [pending, open, reviewing, focusComposer]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (!message || pending || disabled || locked.current || review) return;
    locked.current = true;
    updateMemory({ error: "", notice: "" });
    try {
      const result = await onSend(message, history.slice(-20));
      if (!mounted.current) return;
      if (result.error !== undefined) updateMemory({ error: result.error, notice: "" });
      else {
        updateMemory({ history: [...history, { role: "user", content: message } as ChatMessage, { role: "assistant", content: result.response.reply } as ChatMessage].slice(-20),
          draft: "", error: "", pendingProposal: result.response.proposal && result.response.confirmation_token ? { proposal: result.response.proposal, token: result.response.confirmation_token, request: message } : undefined,
          notice: result.response.proposal ? 'Review the proposed changes. Nothing has been saved.' : "Answer received. Board unchanged." });
      }
    } finally {
      locked.current = false;
      onSettled();
      if (mounted.current && open) input.current?.focus();
    }
  }

  async function applyProposal() {
    if (!review || stale || pending || disabled || locked.current) return;
    locked.current = true;
    updateMemory({ error: '', notice: '' });
    try {
      const result = await onConfirm(review.token);
      if (!mounted.current) return;
      if (result.error !== undefined) updateMemory({ error: result.error, pendingProposal: result.discardProposal ? undefined : review, draft: result.discardProposal ? review.request : draft });
      else updateMemory({ pendingProposal: undefined, error: '', notice: 'Board updated and saved.',
        history: [...history, { role: 'assistant', content: result.response.reply } as ChatMessage].slice(-20) });
    } finally {
      locked.current = false;
      onSettled();
      if (mounted.current && open) input.current?.focus();
    }
  }

  return <aside id="assistant-panel" ref={dialogRef} hidden={!open} className="chat-panel" aria-labelledby="chat-heading" onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose(); } }}>
    <div className="chat-sidebar">
    <header className="chat-heading"><button type="button" className="icon-button chat-close" aria-label="Close assistant" onClick={onClose}>&times;</button><h2 id="chat-heading">Board assistant</h2>
      <p>Ask a question, or describe the cards you want to create, edit, or move.</p></header>
    <div className="chat-history" role="log" aria-label="Chat conversation" aria-live="polite" aria-relevant="additions" tabIndex={0}>
      {history.length === 0 && <p className="chat-empty">Try: “Create a release checklist in To do.”</p>}
      {history.map((message, index) => <div key={index} className={`chat-message chat-${message.role}`}>
        <span>{message.role === "user" ? "You" : "Assistant"}</span><p>{message.content}</p>
      </div>)}
      {pending && <p className="chat-pending" role="status">Working on your request...</p>}
      {review && <section className="chat-proposal" aria-labelledby="proposal-heading" aria-live="off">
        <h3 id="proposal-heading" tabIndex={-1}>Review proposed changes</h3>
        <p>Nothing has been saved. Previews expire after {Math.ceil(review.proposal.expires_in / 60)} minutes.</p>
        {deletions > 0 && <p className="proposal-deletion">This proposal deletes {deletions} {deletions === 1 ? 'card' : 'cards'}. Review their contents before applying.</p>}
        <ol>{review.proposal.changes.map((change, index) => <li key={index}>
          <h4>{({ create_card: 'Create card', update_card: 'Edit card', move_card: 'Move card', delete_card: 'Delete card', restore_card: 'Restore card', rename_column: 'Rename column', assign: 'Assign person', unassign: 'Remove assignment' } as Record<string, string>)[change.action] ?? 'Change'}: {change.item}</h4>
          <dl>{change.fields.map(field => <div key={field.name}><dt>{field.name}</dt><dd><span>Before</span><p>{field.before || '(empty)'}</p><span>After</span><p>{field.after || '(empty)'}</p></dd></div>)}</dl>
        </li>)}</ol>
        {stale && <p role="status">The board changed since this preview. Revise your request to get a new proposal.</p>}
        <div className="proposal-actions">
          <button type="button" className="primary-button" disabled={pending || disabled || stale} onClick={() => void applyProposal()}>Apply changes</button>
          <button type="button" className="quiet-button" disabled={pending} onClick={() => { updateMemory({ pendingProposal: undefined, draft: review.request, error: '', notice: 'Review the board, then send your revised request.' }); input.current?.focus(); }}>Revise request</button>
          <button type="button" className="quiet-button" disabled={pending} onClick={() => updateMemory({ pendingProposal: undefined, error: '', notice: 'Proposal discarded. No changes were saved.' })}>Discard proposal</button>
        </div>
      </section>}
      <div ref={end} />
    </div>
    <form className="chat-form" onSubmit={submit} aria-busy={pending}>
      <label htmlFor="chat-message">Message the assistant</label>
      <textarea id="chat-message" ref={input} value={draft} maxLength={4000} rows={4} disabled={pending || disabled || !!review}
        placeholder="What would you like to change?" onChange={(event) => updateMemory({ draft: event.target.value })} aria-describedby="chat-hint" />
      <p id="chat-hint" className="chat-hint">Review and apply proposals before they change the board. Conversation and previews clear on reload or sign out.</p>
      {error && <p className="chat-error" role="alert">{error}</p>}
      {notice && <p className="chat-notice" role="status">{notice}</p>}
      <button className="primary-button" type="submit" disabled={pending || disabled || !!review || !draft.trim()}>{pending ? "Working..." : error ? "Send again" : "Send message"}</button>
    </form>
    </div>
  </aside>;
}
