import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { KanbanBoard } from './KanbanBoard';
import { BoardApiError, listBoards } from '@/lib/board-api';
import { deleteBoard, leaveBoard, transferOwnership } from '@/lib/sharing-api';
import { boardNames, resetBoardServer, stored } from '@/test/board-server';

vi.mock('@/lib/board-api', async original => ({ ...await original<typeof import('@/lib/board-api')>(), listBoards: vi.fn(), createBoard: vi.fn(), renameBoard: vi.fn(), loadSequence: vi.fn(), loadBoard: vi.fn(), saveBoard: vi.fn(), applyOperations: vi.fn() }));
vi.mock('@/lib/sharing-api', async original => ({ ...await original<typeof import('@/lib/sharing-api')>(), deleteBoard: vi.fn(), leaveBoard: vi.fn(), transferOwnership: vi.fn() }));

vi.mock('@/lib/history-api', async original => ({ ...await original<typeof import('@/lib/history-api')>(), getUndoState: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks(); resetBoardServer();
  stored.people = [{ user_id: 1, name: 'Alex Owner', role: 'owner' }, { user_id: 2, name: 'Sam Member', role: 'member' }];
});

it('assigns several people, displays initials and filters without changing hidden cards', async () => {
  const user = userEvent.setup(); render(<KanbanBoard userId={1} />);
  await user.click(await screen.findByRole('button', { name: 'Edit Draft onboarding' }));
  await user.click(screen.getByRole('checkbox', { name: 'Alex Owner (Owner)' }));
  await user.click(screen.getByRole('checkbox', { name: 'Sam Member' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.getByLabelText('Assigned to Alex Owner')).toHaveTextContent('AO');
  expect(stored.board.columns[0].cards[0].assignee_ids).toEqual([1, 2]);
  await user.selectOptions(screen.getByLabelText('Filter by assignee'), 'me');
  expect(screen.getAllByRole('article')).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Edit Draft onboarding' }));
  await user.click(screen.getByRole('checkbox', { name: 'Alex Owner (Owner)' }));
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  await user.selectOptions(screen.getByLabelText('Filter by assignee'), '2');
  expect(screen.getAllByRole('article')).toHaveLength(1);
  await user.selectOptions(screen.getByLabelText('Filter by assignee'), 'unassigned');
  expect(screen.getAllByRole('article')).toHaveLength(5);
  expect(stored.board.columns.flatMap(column => column.cards)).toHaveLength(6);
});

it('retains an assignment draft after a failed save', async () => {
  const { saveBoard } = await import('@/lib/board-api');
  const user = userEvent.setup(); render(<KanbanBoard userId={1} />);
  await user.click(await screen.findByRole('button', { name: 'Add card to To do' }));
  await user.type(screen.getByLabelText('Title'), 'Assigned new card');
  await user.click(screen.getByRole('checkbox', { name: 'Sam Member' }));
  vi.mocked(saveBoard).mockRejectedValueOnce(new BoardApiError(503));
  await user.click(screen.getByRole('button', { name: 'Create card' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('checkbox', { name: 'Sam Member' })).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Create card' }));
  expect(await screen.findByRole('article', { name: 'Assigned new card' })).toHaveTextContent('SM');
});

it('requires confirmation before deleting and keeps the board on failure', async () => {
  const user = userEvent.setup(); render(<KanbanBoard />);
  await user.click(await screen.findByRole('button', { name: 'Board settings' }));
  const dialog = screen.getByRole('dialog', { name: 'Settings for Project board' });
  await user.click(await within(dialog).findByRole('button', { name: 'Delete board' }));
  expect(deleteBoard).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Cancel action' }));
  await user.click(screen.getByRole('button', { name: 'Delete board' }));
  vi.mocked(deleteBoard).mockRejectedValueOnce(new BoardApiError(409));
  await user.type(screen.getByLabelText('Type the board name to confirm'), 'Project board');
  await user.click(screen.getByRole('button', { name: 'Confirm delete board' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Reload settings and confirm again');
  expect(boardNames.has(1)).toBe(true);
  expect(screen.getByRole('button', { name: 'Confirm delete board' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Reload settings' }));
  await user.click(await screen.findByRole('button', { name: 'Delete board' }));
  vi.mocked(deleteBoard).mockImplementation(async () => { boardNames.delete(1); });
  await user.type(screen.getByLabelText('Type the board name to confirm'), 'Project board');
  await user.click(screen.getByRole('button', { name: 'Confirm delete board' }));
  expect(await screen.findByText('You have no boards. Create a board to get started.')).toBeVisible();
});

it('lets a member leave after confirmation and offers no owner actions', async () => {
  vi.mocked(listBoards).mockResolvedValue([{ id: 1, name: 'Project board', revision: 0, role: 'member' }]);
  const user = userEvent.setup(); render(<KanbanBoard userId={2} />);
  await user.click(await screen.findByRole('button', { name: 'Board settings' }));
  await user.click(await screen.findByRole('button', { name: 'Leave board' }));
  expect(screen.queryByRole('button', { name: 'Delete board' })).not.toBeInTheDocument();
  expect(leaveBoard).not.toHaveBeenCalled();
  vi.mocked(leaveBoard).mockResolvedValue(undefined);
  await user.click(screen.getByRole('button', { name: 'Confirm leave board' }));
  await waitFor(() => expect(leaveBoard).toHaveBeenCalledWith(1));
  expect(await screen.findByText('You have no boards. Create a board to get started.')).toBeVisible();
});

it('transfers only after choosing a member and confirming, then refreshes the role', async () => {
  const user = userEvent.setup(); render(<KanbanBoard />);
  await user.click(await screen.findByRole('button', { name: 'Board settings' }));
  await user.selectOptions(screen.getByLabelText('New owner'), '2');
  await user.click(screen.getByRole('button', { name: 'Transfer ownership' }));
  expect(transferOwnership).not.toHaveBeenCalled();
  vi.mocked(transferOwnership).mockImplementation(async () => {
    vi.mocked(listBoards).mockResolvedValue([{ id: 1, name: 'Project board', revision: 1, role: 'owner' }]);
    return { pending_owner_id: 2, revision: 1 };
  });
  await user.click(screen.getByRole('button', { name: 'Confirm transfer' }));
  await waitFor(() => expect(transferOwnership).toHaveBeenCalledWith(1, 2, 0));
  expect(await screen.findByText('Ownership transfer requested. The nominated Member must accept.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Share board' })).toBeVisible();
});
