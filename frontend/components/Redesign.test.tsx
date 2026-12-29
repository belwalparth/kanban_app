import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { KanbanBoard } from './KanbanBoard';
import { BoardApiError, loadBoard, loadSequence, saveBoard } from '@/lib/board-api';
import { resetBoardServer, stored } from '@/test/board-server';

vi.mock('@/lib/board-api', async original => ({ ...await original<typeof import('@/lib/board-api')>(), listBoards: vi.fn(), createBoard: vi.fn(), renameBoard: vi.fn(), loadBoard: vi.fn(), loadSequence: vi.fn(), saveBoard: vi.fn(), applyOperations: vi.fn() }));
vi.mock('@/lib/history-api', async original => ({ ...await original<typeof import('@/lib/history-api')>(), getUndoState: vi.fn() }));
beforeEach(() => { vi.resetAllMocks(); resetBoardServer(); vi.mocked(loadSequence).mockImplementation(async () => ({ revision: stored.revision })); });
const show = async () => { render(<KanbanBoard />); await screen.findByRole('article', { name: 'Draft onboarding' }); };

it('uses plain copy and searches title/details without deleting filtered cards', async () => {
  const user = userEvent.setup(); await show();
  expect(screen.queryByText('Small steps. Meaningful progress.')).not.toBeInTheDocument();
  await user.type(screen.getByRole('searchbox', { name: 'Search cards' }), 'event map');
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(screen.getByRole('article', { name: 'Research analytics' })).toBeInTheDocument();
  expect(stored.board.columns.flatMap(c => c.cards)).toHaveLength(6);
});

it('asks before discarding a dirty draft and keeps it when requested', async () => {
  const user = userEvent.setup(); await show();
  await user.click(screen.getByRole('button', { name: 'Edit Draft onboarding' }));
  await user.type(screen.getByLabelText('Title'), ' draft');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Title')).toHaveValue('Draft onboarding draft');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('keeps the board usable with the assistant open', async () => {
  const user = userEvent.setup(); await show();
  await user.click(screen.getByRole('button', { name: 'Board assistant' }));
  expect(screen.getByRole('complementary', { name: 'Board assistant' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Edit Draft onboarding' }));
  expect(screen.getByRole('dialog', { name: 'Edit card' })).toBeInTheDocument();
});

it('offers precise movement without dragging', async () => {
  const user = userEvent.setup(); await show();
  await user.click(screen.getByRole('button', { name: 'Move Draft onboarding' }));
  const menu = screen.getByRole('dialog', { name: 'Move card' });
  await user.selectOptions(within(menu).getByLabelText('Destination column'), 'done');
  await user.selectOptions(within(menu).getByLabelText('Position'), 'top');
  await user.click(within(menu).getByRole('button', { name: 'Move card' }));
  await waitFor(() => expect(within(screen.getByRole('region', { name: 'Done column' })).getAllByRole('article')[0]).toHaveAccessibleName('Draft onboarding'));
});

it('optimistically removes one card while another independent save can finish, then rolls back only the failed card', async () => {
  const user = userEvent.setup(); await show();
  const normal = vi.mocked(saveBoard).getMockImplementation()!;
  let fail!: (error: Error) => void;
  vi.mocked(saveBoard).mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  await user.click(screen.getByRole('button', { name: 'Delete Draft onboarding' }));
  expect(screen.queryByRole('article', { name: 'Draft onboarding' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Delete Design sprint plan' })).toBeEnabled();
  vi.mocked(saveBoard).mockImplementation(normal);
  await user.click(screen.getByRole('button', { name: 'Delete Design sprint plan' }));
  await waitFor(() => expect(saveBoard).toHaveBeenCalledTimes(2));
  await act(async () => { fail(new Error('offline')); });
  expect(await screen.findByRole('article', { name: 'Draft onboarding' })).toBeInTheDocument();
  expect(screen.queryByRole('article', { name: 'Design sprint plan' })).not.toBeInTheDocument();
});

it('refreshes on a visible-tab sequence check while preserving an open draft', async () => {
  const user = userEvent.setup(); await show();
  await user.click(screen.getByRole('button', { name: 'Edit Draft onboarding' }));
  await user.type(screen.getByLabelText('Title'), ' unsaved');
  stored.board.columns[1].cards[0].title = 'Changed by teammate'; stored.revision++;
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(loadSequence).toHaveBeenCalled());
  expect(await screen.findByRole('article', { name: 'Changed by teammate' })).toBeInTheDocument();
  expect(screen.getByLabelText('Title')).toHaveValue('Draft onboarding unsaved');
  expect(loadBoard).toHaveBeenCalledTimes(2);
});

it('keeps a column draft version through refresh and retries a conflict only after explicit Enter', async () => {
  const user = userEvent.setup(); await show();
  const input = screen.getByRole('textbox', { name: 'Rename Review' });
  await user.clear(input); await user.type(input, 'My review');
  stored.board.columns[3].title = 'Peer review'; stored.board.columns[3].version = 1; stored.revision++;
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await screen.findByRole('region', { name: 'Peer review column' });
  expect(input).toHaveValue('My review');
  vi.mocked(saveBoard).mockRejectedValueOnce(new BoardApiError(409));
  await user.keyboard('{Enter}');
  await screen.findByText(/Column name was not saved/);
  expect(vi.mocked(saveBoard).mock.calls[0][2].columns[3].version ?? 0).toBe(0);
  expect(saveBoard).toHaveBeenCalledTimes(1);
  await user.keyboard('{Enter}');
  await screen.findByRole('region', { name: 'My review column' });
  expect(vi.mocked(saveBoard).mock.calls[1][2].columns[3].version).toBe(1);
});

it('releases a submitted editor and preserves its failed draft while another card is being edited', async () => {
  const user = userEvent.setup(); await show();
  let reject!: (error: Error) => void;
  vi.mocked(saveBoard).mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
  await user.click(screen.getByRole('button', { name: 'Edit Draft onboarding' }));
  await user.clear(screen.getByLabelText('Title')); await user.type(screen.getByLabelText('Title'), 'First draft');
  await user.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Drag First draft' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Edit Design sprint plan' }));
  await user.clear(screen.getByLabelText('Title')); await user.type(screen.getByLabelText('Title'), 'Second draft');
  await act(async () => { reject(new Error('offline')); });
  expect(screen.getByLabelText('Title')).toHaveValue('Second draft');
  expect(screen.getByText(/Changes to First draft were not saved/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(screen.getByRole('button', { name: 'Discard changes' }));
  await user.click(screen.getByRole('button', { name: 'Reopen unsaved draft' }));
  expect(screen.getByLabelText('Title')).toHaveValue('First draft');
  expect(screen.getByRole('article', { name: 'Draft onboarding' })).toBeInTheDocument();
});
