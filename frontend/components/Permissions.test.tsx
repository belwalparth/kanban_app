import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { KanbanBoard } from './KanbanBoard';
import { listBoards, saveBoard } from '@/lib/board-api';
import { stored, resetBoardServer } from '@/test/board-server';
import { acceptOwnership } from '@/lib/sharing-api';

vi.mock('@/lib/board-api', async original => ({ ...await original<typeof import('@/lib/board-api')>(), listBoards: vi.fn(), createBoard: vi.fn(), renameBoard: vi.fn(), loadSequence: vi.fn(), loadBoard: vi.fn(), saveBoard: vi.fn(), applyOperations: vi.fn() }));
vi.mock('@/lib/history-api', async original => ({ ...await original<typeof import('@/lib/history-api')>(), getUndoState: vi.fn() }));
vi.mock('@/lib/sharing-api', async original => ({ ...await original<typeof import('@/lib/sharing-api')>(), acceptOwnership: vi.fn() }));

const denied = { allowed: false, reason: 'Viewers have read-only access' };
const allowed = { allowed: true, reason: null };
beforeEach(() => {
  vi.resetAllMocks(); resetBoardServer();
  stored.people = [{ user_id: 1, name: 'Alex', role: 'owner' }, { user_id: 2, name: 'Sam', role: 'member' }, { user_id: 3, name: 'Read only', role: 'viewer' }];
});

it('renders server-provided Viewer capabilities and keeps history readable', async () => {
  stored.role = 'viewer';
  stored.allowed_actions = { rename_column: denied, create_in: Object.fromEntries(stored.board.columns.map(column => [column.id, denied])) };
  for (const column of stored.board.columns) for (const card of column.cards) card.allowed_actions = {
    update_card: denied, delete_card: denied, move_to: Object.fromEntries(stored.board.columns.map(column => [column.id, denied])),
    assign: { '1': denied, '2': denied }, unassign: {},
  };
  vi.mocked(listBoards).mockResolvedValue([{ id: 1, name: 'Project board', revision: 0, role: 'viewer' }]);
  render(<KanbanBoard userId={3} />);
  await screen.findByText('You have read-only access. You can view cards, people and history.');
  expect(screen.getByRole('button', { name: 'Add card' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Edit Draft onboarding' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Move Draft onboarding' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Delete Draft onboarding' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'View history for Draft onboarding' })).toBeEnabled();
  expect(screen.getByRole('textbox', { name: 'Rename Backlog' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Share board' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Rename board' })).not.toBeInTheDocument();
});

it('lets a Member self-assign without permitting edits to an unrelated card', async () => {
  stored.role = 'member';
  const card = stored.board.columns[0].cards[0];
  card.allowed_actions = { update_card: { allowed: false, reason: 'Only the creator or an assignee can edit this card' }, assign: { '1': denied, '2': allowed }, unassign: {}, move_to: Object.fromEntries(stored.board.columns.map(column => [column.id, denied])), delete_card: denied };
  const user = userEvent.setup(); render(<KanbanBoard userId={2} />);
  await user.click(await screen.findByRole('button', { name: 'Edit Draft onboarding' }));
  expect(screen.getByLabelText('Title')).toBeDisabled();
  expect(screen.getByLabelText('Details')).toBeDisabled();
  expect(screen.queryByRole('checkbox', { name: 'Read only' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('checkbox', { name: 'Sam' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(saveBoard).toHaveBeenCalled());
  expect(stored.board.columns[0].cards[0].assignee_ids).toEqual([2]);
});

it('offers acceptance only to the nominated Member and refreshes their Owner role', async () => {
  stored.role = 'member'; stored.pending_owner_id = 2;
  vi.mocked(listBoards).mockResolvedValue([{ id: 1, name: 'Project board', revision: 0, role: 'member' }]);
  vi.mocked(acceptOwnership).mockImplementation(async () => {
    stored.role = 'owner'; stored.pending_owner_id = null;
    vi.mocked(listBoards).mockResolvedValue([{ id: 1, name: 'Project board', revision: 1, role: 'owner' }]);
    return { id: 1, name: 'Project board', revision: 1, role: 'owner' };
  });
  const user = userEvent.setup(); render(<KanbanBoard userId={2} />);
  await user.click(await screen.findByRole('button', { name: 'Board settings' }));
  await user.click(await screen.findByRole('button', { name: 'Accept ownership' }));
  expect(acceptOwnership).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Confirm acceptance' }));
  await waitFor(() => expect(acceptOwnership).toHaveBeenCalledWith(1, 0));
  expect(await screen.findByText('You are now the Owner.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Share board' })).toBeVisible();
});
