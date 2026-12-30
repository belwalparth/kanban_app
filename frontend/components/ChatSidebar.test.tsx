import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { KanbanBoard } from "./KanbanBoard";
import { AuthGate } from "./AuthGate";
import { BoardApiError, loadBoard, saveBoard } from "@/lib/board-api";
import { sendChat, confirmChat, type ChatResponse } from "@/lib/chat-api";
import { getAuthConfig, getSession, signIn, signOut } from "@/lib/auth";
import { resetBoardServer, stored } from "@/test/board-server";

vi.mock("@/lib/chat-api", () => ({ sendChat: vi.fn(), confirmChat: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAuthConfig: vi.fn(), getSession: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }));
vi.mock("@/lib/board-api", async (original) => ({ ...await original<typeof import("@/lib/board-api")>(), listBoards: vi.fn(), createBoard: vi.fn(), renameBoard: vi.fn(), loadSequence: vi.fn(), loadBoard: vi.fn(), saveBoard: vi.fn(), applyOperations: vi.fn() }));
vi.mock('@/lib/history-api', async original => ({ ...await original<typeof import('@/lib/history-api')>(), getUndoState: vi.fn() }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAuthConfig).mockResolvedValue({ google: false, demo: true });
  resetBoardServer();
  vi.mocked(sendChat).mockImplementation(async () => ({ reply: "Six cards.", updated: false, state: structuredClone(stored) }));
});
async function show() {
  render(<KanbanBoard />);
  fireEvent.click(await screen.findByRole("button", { name: "Board assistant" }));
  await screen.findByRole("heading", { name: "Board assistant" });
}
function submit(message = "Count the cards") {
  fireEvent.change(screen.getByLabelText("Message the assistant"), { target: { value: message } });
  fireEvent.submit(screen.getByRole("button", { name: /Send message|Send again/ }).closest("form")!);
}

it("sends trimmed messages with the current revision/history and renders text safely", async () => {
  vi.mocked(sendChat).mockResolvedValueOnce({ reply: '<img src=x onerror="alert(1)">', updated: false, state: structuredClone(stored) });
  await show();
  submit("  Count the cards  ");
  expect(await screen.findByText('<img src=x onerror="alert(1)">')).toBeInTheDocument();
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
  expect(sendChat).toHaveBeenCalledWith(0, "Count the cards", [], 1);
  expect(screen.getByLabelText("Message the assistant")).toHaveValue("");
  submit("What next?");
  await screen.findByText("Six cards.");
  expect(sendChat).toHaveBeenLastCalledWith(0, "What next?", [
    { role: "user", content: "Count the cards" }, { role: "assistant", content: '<img src=x onerror="alert(1)">' },
  ], 1);
  expect(saveBoard).not.toHaveBeenCalled();
});

it("applies reviewed AI changes only after confirmation and uses its revision for the next manual save", async () => {
  const next = structuredClone(stored);
  next.revision = 1;
  const card = next.board.columns[0].cards.shift()!;
  card.title = "AI edited card";
  next.board.columns[4].cards.push(card);
  next.board.columns[1].cards.push({ id: "ai-new", title: "AI new card", details: "Added by assistant" });
  vi.mocked(sendChat).mockResolvedValue({ reply: "Changes prepared.", updated: false, state: stored, confirmation_token: 'synthetic-confirmation', proposal: { revision: 0, operations: [], expires_in: 600, changes: [{ action: 'create_card', item: 'AI new card', destructive: false, fields: [{ name: 'Title', before: 'Not present', after: 'AI new card' }] }] } });
  vi.mocked(confirmChat).mockResolvedValue({ reply: 'Reviewed changes applied.', updated: true, state: next });
  await show();
  submit("Create, edit, and move cards");
  await screen.findByRole('heading', { name: 'Review proposed changes' });
  expect(screen.queryByRole('article', { name: 'AI new card' })).not.toBeInTheDocument();
  expect(confirmChat).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
  await screen.findByText("Board updated and saved.");
  expect(within(screen.getByRole("region", { name: "Done column" })).getByRole("article", { name: "AI edited card" })).toBeInTheDocument();
  expect(screen.getByRole("article", { name: "AI new card" })).toHaveTextContent("Added by assistant");
  vi.mocked(saveBoard).mockImplementationOnce(async (state) => ({ ...state, revision: 2 }));
  fireEvent.click(screen.getByRole("button", { name: "Delete AI new card" }));
  await waitFor(() => expect(saveBoard).toHaveBeenCalled());
  expect(vi.mocked(saveBoard).mock.calls[0][0].revision).toBe(1);
});

it("prevents duplicate submissions while allowing independent manual edits during AI requests, then restores focus", async () => {
  let finish!: (value: ChatResponse) => void;
  vi.mocked(sendChat).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  await show();
  submit();
  fireEvent.submit(screen.getByRole("button", { name: "Working..." }).closest("form")!);
  expect(sendChat).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText("Message the assistant")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Delete Draft onboarding" })).toBeEnabled();
  await act(async () => finish({ reply: "Done", updated: false, state: stored }));
  expect(screen.getByLabelText("Message the assistant")).toHaveFocus();
});

function deletionPreview(): ChatResponse {
  return { reply: 'Review the deletion.', updated: false, state: structuredClone(stored), confirmation_token: 'synthetic-delete-token', proposal: {
    revision: stored.revision, expires_in: 600,
    operations: [{ type: 'delete_card', id: 'card-1', expected_version: 0 }],
    changes: [{ action: 'delete_card', item: 'Draft onboarding', destructive: true, fields: [{ name: 'Details', before: '<script>untrusted card text</script>', after: 'Deleted' }] }],
  } };
}

it('retains a plain-text destructive preview on close and guards navigation until discarded', async () => {
  vi.mocked(sendChat).mockResolvedValue(deletionPreview());
  await show(); submit('Delete the onboarding card');
  await screen.findByRole('heading', { name: 'Review proposed changes' });
  expect(screen.getByText('<script>untrusted card text</script>')).toBeInTheDocument();
  expect(screen.getByText(/This proposal deletes 1 card/)).toBeInTheDocument();
  expect(screen.getByRole('article', { name: 'Draft onboarding' })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Board' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Close assistant' }));
  fireEvent.click(screen.getByRole('button', { name: 'Board assistant' }));
  expect(screen.getByRole('button', { name: 'Apply changes' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Discard proposal' }));
  expect(screen.getByRole('combobox', { name: 'Board' })).toBeEnabled();
  expect(confirmChat).not.toHaveBeenCalled();
});

it('invalidates a preview after an independent manual save and requires a revised request', async () => {
  vi.mocked(sendChat).mockResolvedValue(deletionPreview());
  await show(); submit('Delete onboarding');
  await screen.findByRole('button', { name: 'Apply changes' });
  fireEvent.click(screen.getByRole('button', { name: 'Delete Research analytics' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Apply changes' })).toBeDisabled());
  expect(screen.getByText(/The board changed since this preview/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Revise request' }));
  expect(screen.getByLabelText('Message the assistant')).toHaveValue('Delete onboarding');
  expect(confirmChat).not.toHaveBeenCalled();
  expect(sendChat).toHaveBeenCalledTimes(1);
});

it('requires explicit board reload after an uncertain confirmation and never retries it', async () => {
  vi.mocked(sendChat).mockResolvedValue(deletionPreview());
  vi.mocked(confirmChat).mockRejectedValue(new Error('connection lost'));
  await show(); submit('Delete onboarding');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply changes' }));
  await screen.findByRole('button', { name: 'Reload board' });
  expect(screen.queryByRole('button', { name: 'Apply changes' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Message the assistant')).toHaveValue('Delete onboarding');
  expect(screen.getByRole('button', { name: 'Send again' })).toBeDisabled();
  expect(confirmChat).toHaveBeenCalledExactlyOnceWith('synthetic-delete-token', 1);
  expect(sendChat).toHaveBeenCalledTimes(1);
});

it('clears an expired preview while retaining the original request for explicit resubmission', async () => {
  vi.mocked(sendChat).mockResolvedValue(deletionPreview());
  vi.mocked(confirmChat).mockRejectedValue(new BoardApiError(422));
  await show(); submit('Delete onboarding');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply changes' }));
  await screen.findByText(/This preview is invalid or expired/);
  expect(screen.getByLabelText('Message the assistant')).toHaveValue('Delete onboarding');
  expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Apply changes' })).not.toBeInTheDocument();
});

it('clears a private preview and its navigation guard when confirmation discovers access loss', async () => {
  vi.mocked(sendChat).mockResolvedValue(deletionPreview());
  vi.mocked(confirmChat).mockRejectedValue(new BoardApiError(404));
  await show(); submit('Delete onboarding');
  fireEvent.click(await screen.findByRole('button', { name: 'Apply changes' }));
  await screen.findByText(/Your access to this board has ended/);
  expect(screen.queryByRole('heading', { name: 'Review proposed changes' })).not.toBeInTheDocument();
  expect(screen.queryByText('<script>untrusted card text</script>')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'New board' })).toBeEnabled();
});

it('prevents duplicate confirmations while leaving manual controls available', async () => {
  vi.mocked(sendChat).mockResolvedValue(deletionPreview());
  let finish!: (response: ChatResponse) => void;
  vi.mocked(confirmChat).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  await show(); submit('Delete onboarding');
  const apply = await screen.findByRole('button', { name: 'Apply changes' });
  fireEvent.click(apply); fireEvent.click(apply);
  expect(confirmChat).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Delete Research analytics' })).toBeEnabled();
  await act(async () => finish({ reply: 'Applied.', updated: true, state: { ...stored, revision: 1 } }));
  await screen.findByText('Board updated and saved.');
});

it.each([413, 429, 502, 503, 504, 422])("retains a failed draft for explicit retry after HTTP %s", async (status) => {
  vi.mocked(sendChat).mockRejectedValueOnce(new BoardApiError(status));
  await show();
  submit("Keep this request");
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Message the assistant")).toHaveValue("Keep this request");
  expect(within(screen.getByRole("log")).queryByText("Keep this request")).not.toBeInTheDocument();
  expect(sendChat).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Send again" }));
  await screen.findByText("Six cards.");
  expect(sendChat).toHaveBeenLastCalledWith(0, "Keep this request", [], 1);
});

it("reloads a conflict and sends a fresh revision only after explicit resubmission", async () => {
  vi.mocked(sendChat).mockRejectedValueOnce(new BoardApiError(409));
  await show();
  const latest = structuredClone(stored);
  latest.revision = 8;
  latest.board.columns[0].title = "Latest backlog";
  vi.mocked(loadBoard).mockResolvedValueOnce(latest);
  submit();
  expect(await screen.findByRole("alert")).toHaveTextContent("latest version is loaded");
  expect(screen.getByLabelText("Rename Latest backlog")).toBeInTheDocument();
  expect(sendChat).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Send again" }));
  await waitFor(() => expect(sendChat).toHaveBeenCalledTimes(2));
  expect(sendChat).toHaveBeenLastCalledWith(8, "Count the cards", [], 1);
});

it("blocks writes when conflict reload fails and recovers with Reload board", async () => {
  await show();
  vi.mocked(sendChat).mockRejectedValueOnce(new BoardApiError(409));
  vi.mocked(loadBoard).mockRejectedValueOnce(new Error("offline"));
  submit();
  await screen.findByRole("button", { name: "Reload board" });
  expect(screen.getByRole("button", { name: "Send again" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Reload board" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Send again" })).toBeEnabled());
});

it("preserves a read-only generation request after a network failure without blocking manual work", async () => {
  await show();
  vi.mocked(sendChat).mockRejectedValueOnce(new Error("connection lost"));
  submit();
  await screen.findByText(/No changes were saved/);
  expect(screen.getByRole("button", { name: "Send again" })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Delete Draft onboarding' })).toBeEnabled();
  expect(sendChat).toHaveBeenCalledTimes(1);
});

it("keeps at most twenty conversation entries", async () => {
  await show();
  for (let i = 0; i < 12; i++) {
    submit(`Question ${i}`);
    await waitFor(() => expect(screen.getByLabelText("Message the assistant")).toHaveValue(""));
  }
  expect(vi.mocked(sendChat).mock.calls[11][2]).toHaveLength(20);
  expect(within(screen.getByRole("log")).queryByText("Question 0")).not.toBeInTheDocument();
});

it("clears history and drafts on logout and returns to login when chat expires", async () => {
  vi.mocked(getSession).mockResolvedValue({ username: "user" });
  vi.mocked(signIn).mockResolvedValue({ username: "user" });
  vi.mocked(signOut).mockResolvedValue(undefined);
  render(<AuthGate />);
  fireEvent.click(await screen.findByRole("button", { name: "Board assistant" }));
  await screen.findByRole("heading", { name: "Board assistant" });
  submit();
  await screen.findByText("Six cards.");
  fireEvent.change(screen.getByLabelText("Message the assistant"), { target: { value: "Private draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByLabelText("Username");
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Username"), "user");
  await user.type(screen.getByLabelText("Password"), "password");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  fireEvent.click(await screen.findByRole("button", { name: "Board assistant" }));
  await screen.findByRole("heading", { name: "Board assistant" });
  expect(screen.getByLabelText("Message the assistant")).toHaveValue("");
  expect(screen.queryByText("Six cards.")).not.toBeInTheDocument();
  vi.mocked(sendChat).mockRejectedValueOnce(new BoardApiError(401));
  submit();
  await screen.findByLabelText("Username");
  expect(screen.queryByRole("log")).not.toBeInTheDocument();
});

it("opens on demand, preserves drafts and history on close, and restores launcher focus", async () => {
  render(<KanbanBoard />);
  const launcher = await screen.findByRole("button", { name: "Board assistant" });
  expect(screen.queryByRole("dialog", { name: "Board assistant" })).not.toBeInTheDocument();
  launcher.focus();
  fireEvent.click(launcher);
  expect(screen.getByLabelText("Message the assistant")).toHaveFocus();
  submit("Remember this question");
  await screen.findByText("Six cards.");
  fireEvent.change(screen.getByLabelText("Message the assistant"), { target: { value: "Keep this draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Close assistant" }));
  expect(launcher).toHaveFocus();
  expect(launcher).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(launcher);
  expect(screen.getByLabelText("Message the assistant")).toHaveValue("Keep this draft");
  expect(screen.getByRole("log")).toHaveTextContent("Remember this question");
  expect(screen.getByRole("log")).toHaveTextContent("Six cards.");
});
