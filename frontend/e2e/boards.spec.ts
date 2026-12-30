import { test, expect } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.request.post("/api/auth/login", { data: { username: "user", password: "password" } });
});

test("workbench navigation selects real boards and respects unsaved drafts", async ({ page, boardStore }, testInfo) => {
  boardStore.additional.set(2, { name: "Second board", state: { revision: 0, board: { columns: structuredClone(boardStore.state.board.columns).map(column => ({ ...column, cards: [] })) } } });
  const hydrationErrors: string[] = [];
  page.on('console', message => { if (message.type() === 'error' && /hydration|hydrated/i.test(message.text())) hydrationErrors.push(message.text()); });
  await page.goto('/');
  const second = page.getByRole('button', { name: 'Open board Second board', exact: true });
  if (testInfo.project.name === 'mobile') {
    await expect(second).toBeHidden();
    await page.getByLabel('Board navigation', { exact: true }).click();
  }
  await second.click();
  await expect(page.getByRole('heading', { name: 'Second board' })).toBeVisible();
  await expect(second).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open board Project board', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(6);
  await page.getByRole('button', { name: 'Edit Draft onboarding' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Keep this draft');
  await expect(second).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Project board', exact: true })).toBeVisible();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Keep this draft');
  expect(hydrationErrors).toEqual([]);
});

test("create, rename, switch, history and reload preserve independent boards", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Project board" })).toBeVisible();
  await page.getByRole("button", { name: "New board", exact: true }).click();
  await expect(page.getByLabel("Board name", { exact: true })).toBeFocused();
  await page.getByLabel("Board name", { exact: true }).fill("Launch work");
  await page.getByRole("button", { name: "Create board", exact: true }).click();
  await expect(page).toHaveURL(/\?board=2$/);
  await expect(page.getByRole("heading", { name: "Launch work" })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByRole("button", { name: "Add card to Backlog" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Only on launch board");
  await page.getByRole("button", { name: "Create card", exact: true }).click();
  await expect(page.getByRole("article", { name: "Only on launch board" })).toBeVisible();
  await page.getByRole("textbox", { name: "Rename Review" }).fill("Launch review");
  await page.getByRole("textbox", { name: "Rename Review" }).press("Enter");
  await expect(page.getByRole("region", { name: "Launch review column" })).toBeVisible();
  await page.getByRole("button", { name: "Rename board", exact: true }).click();
  await page.getByLabel("Board name", { exact: true }).fill("Release board");
  await page.getByRole("button", { name: "Save board name" }).click();
  await expect(page.getByRole("heading", { name: "Release board" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rename board", exact: true })).toBeFocused();
  await page.getByLabel("Board", { exact: true }).selectOption("1");
  await expect(page.getByRole("article")).toHaveCount(6);
  await expect(page.getByRole("article", { name: "Only on launch board" })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Release board" })).toBeVisible();
  await expect(page.getByRole("article", { name: "Only on launch board" })).toBeVisible();
  await expect(page.getByText('Your board is saved.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("region", { name: "Launch review column" })).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Project board" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("assistant drafts and conversations are private to the selected board", async ({ page, boardStore }) => {
  boardStore.additional.set(2, { name: "Second board", state: { revision: 0, board: { columns: structuredClone(boardStore.state.board.columns).map(column => ({ ...column, cards: [] })) } } });
  const calls: { id: number; history: unknown[] }[] = [];
  await page.route("**/api/boards/*/chat", async route => {
    const id = Number(new URL(route.request().url()).pathname.split("/")[3]);
    const body = route.request().postDataJSON();
    calls.push({ id, history: body.history });
    await route.fulfill({ json: { reply: `Answer for board ${id}`, updated: false, state: id === 1 ? boardStore.state : boardStore.additional.get(id)!.state } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Board assistant", exact: true }).click();
  await page.getByLabel("Message the assistant").fill("First conversation");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("log")).toContainText("Answer for board 1");
  await page.getByLabel("Message the assistant").fill("First draft");
  await page.keyboard.press("Escape");
  await page.getByLabel("Board", { exact: true }).selectOption("2");
  await expect(page.getByRole("heading", { name: "Second board" })).toBeVisible();
  await page.getByRole("button", { name: "Board assistant", exact: true }).click();
  await expect(page.getByLabel("Message the assistant")).toHaveValue("");
  await expect(page.getByRole("log")).not.toContainText("First conversation");
  await page.getByLabel("Message the assistant").fill("Second conversation");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("log")).toContainText("Answer for board 2");
  expect(calls).toEqual([{ id: 1, history: [] }, { id: 2, history: [] }]);
  await page.keyboard.press("Escape");
  await page.getByLabel("Board", { exact: true }).selectOption("1");
  await page.getByRole("button", { name: "Board assistant", exact: true }).click();
  await expect(page.getByLabel("Message the assistant")).toHaveValue("First draft");
  await expect(page.getByRole("log")).toContainText("First conversation");
  await expect(page.getByRole("log")).not.toContainText("Second conversation");
});

test("history navigation waits for a pending AI proposal and its review without losing the reply", async ({ page, boardStore }) => {
  boardStore.additional.set(2, { name: "Second board", state: { revision: 0, board: { columns: structuredClone(boardStore.state.board.columns).map(column => ({ ...column, cards: [] })) } } });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/boards/2/chat", async route => {
    await gate;
    const second = boardStore.additional.get(2)!;
    await route.fulfill({ json: { reply: 'Second board proposal', updated: false, state: second.state, confirmation_token: 'synthetic-second-token', proposal: { revision: second.state.revision, expires_in: 600, operations: [{ type: 'create_card', id: 'pending-second', column_id: 'backlog', title: 'Second board AI only', details: '' }], changes: [{ action: 'create_card', item: 'Second board AI only', destructive: false, fields: [{ name: 'Title', before: 'Not present', after: 'Second board AI only' }] }] } } });
  });
  await page.route('**/api/boards/2/chat/confirm', async route => {
    const second = boardStore.additional.get(2)!;
    expect(route.request().postDataJSON()).toEqual({ token: 'synthetic-second-token' });
    second.state.revision++;
    second.state.board.columns[0].cards.push({ id: 'pending-second', title: 'Second board AI only', details: '' });
    await route.fulfill({ json: { reply: 'Second board saved', updated: true, state: second.state } });
  });
  try {
    await page.goto("/");
    await page.getByLabel("Board", { exact: true }).selectOption("2");
    await expect(page.getByRole("heading", { name: "Second board" })).toBeVisible();
    await page.getByRole("button", { name: "Board assistant", exact: true }).click();
    await page.getByLabel("Message the assistant").fill("Create a temporary card");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Working on your request...")).toBeVisible();
    await page.getByRole("button", { name: "Close assistant" }).click();
    await page.goBack();
    await expect(page.getByText(/Your board will switch afterward/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Second board" })).toBeVisible();
    release();
    await page.getByRole('button', { name: 'Board assistant', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Review proposed changes' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Second board', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Apply changes' }).click();
    await expect(page.getByRole("heading", { name: "Project board" })).toBeVisible();
    await expect(page.getByRole("article", { name: "Second board AI only" })).toHaveCount(0);
    await page.goForward();
    await expect(page.getByRole("article", { name: "Second board AI only" })).toBeVisible();
    await page.getByRole("button", { name: "Board assistant", exact: true }).click();
    await expect(page.getByRole("log")).toContainText("Second board saved");
  } finally { release(); }
});

test("invalid board links recover through the selector without revealing other board data", async ({ page }) => {
  await page.goto("/?board=999");
  await expect(page.locator(".session-retry").getByRole("alert")).toContainText("unavailable");
  await expect(page.getByRole("article")).toHaveCount(0);
  await page.getByLabel("Board", { exact: true }).selectOption("1");
  await expect(page.getByRole("heading", { name: "Project board" })).toBeVisible();
});

test("board selection works with keyboard and mobile controls without overflowing long names", async ({ page, boardStore }, testInfo) => {
  const name = "Second " + "board".repeat(15);
  boardStore.additional.set(2, { name, state: { revision: 0, board: { columns: structuredClone(boardStore.state.board.columns).map(column => ({ ...column, cards: [] })) } } });
  await page.goto("/");
  const picker = page.getByLabel("Board", { exact: true });
  await expect(page.getByRole("heading", { name: "Project board" })).toBeVisible();
  if (testInfo.project.name === "desktop") {
    await picker.focus();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
  } else await picker.selectOption("2");
  await expect(page.getByRole("heading", { name: `${name}`, exact: true })).toBeVisible();
  await expect(picker).toHaveValue("2");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("Back during pending creation keeps URL and board aligned after the new board is saved", async ({ page, boardStore }) => {
  boardStore.additional.set(2, { name: "Second board", state: { revision: 0, board: { columns: structuredClone(boardStore.state.board.columns).map(column => ({ ...column, cards: [] })) } } });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/boards", async route => {
    if (route.request().method() === "POST") await gate;
    await route.fallback();
  });
  try {
    await page.goto("/");
    await page.getByLabel("Board", { exact: true }).selectOption("2");
    await expect(page.getByRole("heading", { name: "Second board" })).toBeVisible();
    await page.getByRole("button", { name: "New board", exact: true }).click();
    await page.getByLabel("Board name", { exact: true }).fill("Third board");
    await page.getByRole("button", { name: "Create board", exact: true }).click();
    await expect(page.getByRole("button", { name: "Saving...", exact: true })).toBeVisible();
    await page.goBack();
    await expect(page.getByText(/Your board will switch afterward/)).toBeVisible();
    release();
    await expect(page.getByRole("heading", { name: "Project board" })).toBeVisible();
    await expect(page).toHaveURL(/\?board=1$/);
    await expect(page.getByRole("option", { name: "Third board", exact: true })).toHaveCount(1);
  } finally { release(); }
});
