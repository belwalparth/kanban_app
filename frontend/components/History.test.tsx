import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { KanbanBoard } from './KanbanBoard';
import { BoardApiError, applyOperations, saveBoard } from '@/lib/board-api';
import { changeHistory, getHistory, getDeletedCards, getUndoState, type HistoryEvent, type HistoryStep } from '@/lib/history-api';
import { resetBoardServer, stored } from '@/test/board-server';
import { sendChat, confirmChat } from '@/lib/chat-api';

vi.mock('@/lib/board-api', async original => ({ ...await original<typeof import('@/lib/board-api')>(), listBoards: vi.fn(), createBoard: vi.fn(), renameBoard: vi.fn(), loadSequence: vi.fn(), loadBoard: vi.fn(), saveBoard: vi.fn(), applyOperations: vi.fn() }));
vi.mock('@/lib/history-api', async original => ({ ...await original<typeof import('@/lib/history-api')>(), getUndoState: vi.fn(), getHistory: vi.fn(), getDeletedCards: vi.fn(), changeHistory: vi.fn() }));
vi.mock('@/lib/chat-api', () => ({ sendChat: vi.fn(), confirmChat: vi.fn() }));
const step = (id: string): HistoryStep => ({ group_id: id.repeat(32), source: 'user', operation: 'update_card', count: 1 });
const event: HistoryEvent = { id: 2, seq: 4, actor_id: 1, actor_name: 'Alice', source: 'assistant', group_id: 'a'.repeat(32), operation: 'update_card', action: 'apply', related_group_id: null, entity_type: 'card', entity_id: 'card-1', before: { kind: 'card', title: 'Before' }, after: { kind: 'card', title: 'After' }, created_at: 1000 };
beforeEach(() => {
  vi.resetAllMocks(); resetBoardServer();
  vi.mocked(getHistory).mockResolvedValue({ items: [], next_cursor: null });
  vi.mocked(getDeletedCards).mockResolvedValue({ items: [], next_cursor: null });
});

it('undoes and redoes through buttons/shortcuts using the current incarnation', async () => {
  const user = userEvent.setup();
  vi.mocked(getUndoState).mockResolvedValue({ undo: step('a'), redo: null });
  vi.mocked(changeHistory).mockImplementation(async (_id, action) => {
    stored.board.columns[0].cards[0].title = action === 'undo' ? 'Undone title' : 'Redone title';
    stored.revision += 1;
    vi.mocked(getUndoState).mockResolvedValue(action === 'undo' ? { undo: null, redo: step('b') } : { undo: step('c'), redo: null });
    return structuredClone(stored);
  });
  render(<KanbanBoard />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled());
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByRole('article', { name: 'Undone title' })).toBeVisible();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled());
  fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true });
  expect(await screen.findByRole('article', { name: 'Redone title' })).toBeVisible();
  expect(changeHistory).toHaveBeenNthCalledWith(1, 1, 'undo', step('a').group_id);
  expect(changeHistory).toHaveBeenNthCalledWith(2, 1, 'redo', step('b').group_id);
});

it('leaves native undo in text fields and editable content untouched', async () => {
  const user = userEvent.setup();
  vi.mocked(getUndoState).mockResolvedValue({ undo: step('a'), redo: null });
  render(<KanbanBoard />);
  await user.click(await screen.findByRole('button', { name: 'Edit Draft onboarding' }));
  const key = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
  fireEvent(screen.getByLabelText('Title'), key);
  expect(key.defaultPrevented).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  const editable = document.createElement('div'); editable.setAttribute('contenteditable', 'true'); document.body.append(editable);
  const editKey = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true });
  fireEvent(editable, editKey); editable.remove();
  expect(editKey.defaultPrevented).toBe(false);
  expect(changeHistory).not.toHaveBeenCalled();
});

it('offers delete undo for that exact group and preserves the card ID', async () => {
  const user = userEvent.setup();
  const original = structuredClone(stored.board);
  const save = vi.mocked(saveBoard).getMockImplementation()!;
  vi.mocked(saveBoard).mockImplementation(async (...args) => {
    const saved = await save(...args); stored.change_group_id = step('a').group_id; saved.change_group_id = stored.change_group_id;
    vi.mocked(getUndoState).mockResolvedValue({ undo: step('a'), redo: null }); return saved;
  });
  vi.mocked(changeHistory).mockImplementation(async () => { stored.board = original; stored.revision += 1; stored.change_group_id = step('b').group_id; return structuredClone(stored); });
  render(<KanbanBoard />);
  await user.click(await screen.findByRole('button', { name: 'Delete Draft onboarding' }));
  await user.click(await screen.findByRole('button', { name: 'Undo deletion' }));
  expect(await screen.findByRole('article', { name: 'Draft onboarding' })).toBeVisible();
  expect(stored.board.columns[0].cards[0].id).toBe('card-1');
  expect(changeHistory).toHaveBeenCalledWith(1, 'undo', step('a').group_id);
  expect(screen.queryByRole('button', { name: 'Undo deletion' })).not.toBeInTheDocument();
});

it('shows who/what/when with pagination and per-card history', async () => {
  const user = userEvent.setup();
  vi.mocked(getHistory).mockResolvedValueOnce({ items: [event], next_cursor: 4 }).mockResolvedValueOnce({ items: [{ ...event, id: 1, seq: 3, actor_name: 'Bob' }], next_cursor: null }).mockResolvedValue({ items: [event], next_cursor: null });
  render(<KanbanBoard />);
  await user.click(await screen.findByRole('button', { name: 'Board history' }));
  const dialog = screen.getByRole('dialog', { name: 'Board history' });
  expect(await within(dialog).findByText(/Alice.*Assistant/)).toBeVisible();
  expect(within(dialog).getByText('Edited card')).toBeVisible();
  expect(dialog.querySelector('time')).toHaveAttribute('datetime');
  await user.click(within(dialog).getByRole('button', { name: 'Load more' }));
  expect(await within(dialog).findByText(/Bob.*Assistant/)).toBeVisible();
  expect(getHistory).toHaveBeenCalledWith(1, undefined, 4);
  await user.click(within(dialog).getAllByRole('button', { name: 'View card history' })[0]);
  expect(await screen.findByRole('dialog', { name: 'Card history: After' })).toBeVisible();
  await waitFor(() => expect(getHistory).toHaveBeenCalledWith(1, 'card-1'));
});

it('restores a deleted card using its current version and refreshes the list', async () => {
  const user = userEvent.setup();
  vi.mocked(getDeletedCards).mockResolvedValue({ items: [{ id: 'deleted-card', title: 'Deleted work', version: 7, column_id: 'todo', deleted_at: 1000 }], next_cursor: null });
  vi.mocked(applyOperations).mockImplementation(async () => {
    stored.board.columns[1].cards.push({ id: 'deleted-card', title: 'Deleted work', details: '', version: 8 }); stored.revision += 1;
    vi.mocked(getDeletedCards).mockResolvedValue({ items: [], next_cursor: null }); return structuredClone(stored);
  });
  render(<KanbanBoard />);
  await user.click(await screen.findByRole('button', { name: 'Board history' }));
  await user.click(screen.getByRole('button', { name: 'Deleted cards' }));
  await user.click(await screen.findByRole('button', { name: 'Restore Deleted work' }));
  expect(applyOperations).toHaveBeenCalledWith(1, [{ type: 'restore_card', id: 'deleted-card', expected_version: 7 }]);
  expect(await screen.findByText('No deleted cards.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Close history' }));
  expect(screen.getByRole('article', { name: 'Deleted work' })).toBeVisible();
});

it('clears private history when pagination discovers that access ended', async () => {
  const user = userEvent.setup();
  vi.mocked(getHistory).mockResolvedValueOnce({ items: [event], next_cursor: 4 }).mockRejectedValueOnce(new BoardApiError(404));
  render(<KanbanBoard />);
  await user.click(await screen.findByRole('button', { name: 'Board history' }));
  expect(await screen.findByText(/Alice.*Assistant/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Load more' }));
  expect(await screen.findByText(/Your access to this board has ended/)).toBeVisible();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByText(/Alice.*Assistant/)).not.toBeInTheDocument();
});

it('offers one undo step for an assistant deletion after preserving its reply', async () => {
  const user = userEvent.setup();
  const changed = structuredClone(stored); changed.revision += 1; changed.change_group_id = step('a').group_id;
  changed.board.columns[0].cards.shift();
  vi.mocked(sendChat).mockResolvedValue({ reply: 'Prepared removal', updated: false, state: structuredClone(stored), confirmation_token: 'synthetic-history-token', proposal: { revision: stored.revision, expires_in: 600, operations: [{ type: 'delete_card', id: 'card-1', expected_version: 0 }], changes: [{ action: 'delete_card', item: 'Draft onboarding', destructive: true, fields: [] }] } });
  vi.mocked(confirmChat).mockResolvedValue({ reply: 'Removed one card', updated: true, state: changed });
  vi.mocked(getUndoState).mockResolvedValue({ undo: step('a'), redo: null });
  vi.mocked(changeHistory).mockImplementation(async () => { stored.revision = 2; stored.change_group_id = step('b').group_id; return structuredClone(stored); });
  render(<KanbanBoard />);
  await user.click(await screen.findByRole('button', { name: 'Board assistant' }));
  await user.type(screen.getByLabelText('Message the assistant'), 'Remove a card');
  await user.click(screen.getByRole('button', { name: 'Send message' }));
  expect(await screen.findByText('Prepared removal')).toBeVisible();
  expect(screen.getByRole('article', { name: 'Draft onboarding' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Apply changes' }));
  expect(await screen.findByText('Removed one card')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Close assistant' }));
  expect(screen.queryByRole('article', { name: 'Draft onboarding' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Undo assistant changes' }));
  expect(await screen.findByRole('article', { name: 'Draft onboarding' })).toBeVisible();
  expect(changeHistory).toHaveBeenCalledWith(1, 'undo', step('a').group_id);
});
