"use client";
import { useEffect, useRef, useState } from "react";
import { MAX_COLUMN_TITLE } from "@/lib/limits";

export function ColumnTitle({ title, version = 0, disabled, onRename, columnId, onEditingChange }: {
  title: string; version?: number; disabled: boolean; onRename: (title: string, version: number) => Promise<{ saved: boolean; version?: number }>;
  columnId: string; onEditingChange: (id: string, dirty: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const cancel = useRef(false);
  const draftVersion = useRef(version);
  useEffect(() => () => onEditingChange(columnId, false), [columnId, onEditingChange]);
  function clearDraft() { setDraft(null); onEditingChange(columnId, false); }
  async function commit(retry = false) {
    if (cancel.current) { cancel.current = false; return; }
    if (error && !retry) return;
    if (draft === null) return;
    const next = draft.trim();
    if (!next) { clearDraft(); setError("Column name cannot be blank."); return; }
    if (next === title) { clearDraft(); return; }
    const result = await onRename(next, draftVersion.current);
    if (result.saved) { clearDraft(); setError(""); }
    else { if (result.version !== undefined) draftVersion.current = result.version; setError("Column name was not saved. Press Enter to retry or Escape to cancel."); }
  }
  return <div className="column-name">
    <input aria-label={`Rename ${title}`} maxLength={MAX_COLUMN_TITLE} value={draft ?? title} disabled={disabled} aria-invalid={!!error}
      onChange={(event) => { if (draft === null) draftVersion.current = version; setDraft(event.target.value); onEditingChange(columnId, true); setError(""); }} onBlur={() => { void commit(); }}
      onKeyDown={(event) => {
        if (event.key === "Enter") { event.preventDefault(); void commit(true); }
        if (event.key === "Escape") { cancel.current = true; clearDraft(); setError(""); event.currentTarget.blur(); }
      }} />
    {error && <small className="column-error">{error}</small>}
  </div>;
}
