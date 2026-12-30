import { readFileSync } from 'node:fs';
import { test, expect, type BrowserContext } from '@playwright/test';

test.skip(process.env.KANBAN_ASSISTANT_E2E !== '1' || process.env.PLAYWRIGHT_BASE_URL !== 'http://localhost:8003', 'Requires the opt-in disposable synthetic assistant fixture on localhost:8003');

test.beforeEach(async ({ page, context }, testInfo) => {
  const all = JSON.parse(readFileSync('../.vercel/part20-sessions.json', 'utf8')) as Record<string, { cookie: Parameters<BrowserContext['addCookies']>[0][number] }>;
  await context.addCookies([all[`assistant-${testInfo.project.name}-owner`].cookie]);
  const response = await page.request.post('/api/boards', { data: { name: `Assistant review ${testInfo.project.name} ${Date.now()}` } });
  expect(response.status()).toBe(201);
  const board = await response.json() as { id: number };
  await page.goto(`/?board=${board.id}`);
  await page.getByRole('button', { name: 'Board assistant', exact: true }).click();
});

test('real signed confirmation creates a single history group, rejects replay and supports undo', async ({ page }) => {
  const id = new URL(page.url()).searchParams.get('board');
  const url = `/api/boards/${id}`;
  const original = await (await page.request.get(url)).json();
  const reply = page.waitForResponse(response => response.url().endsWith(`${url}/chat`) && response.request().method() === 'POST');
  await page.getByLabel('Message the assistant').fill('Synthetic: create a reviewed card');
  await page.getByRole('button', { name: 'Send message' }).click();
  const proposal = await (await reply).json() as { confirmation_token: string };
  await expect(page.getByRole('heading', { name: 'Review proposed changes' })).toBeVisible();
  expect(await (await page.request.get(url)).json()).toEqual(original);
  await expect(page.getByRole('article', { name: 'Reviewed assistant card' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Apply changes' }).click();
  await expect(page.getByText('Board updated and saved.', { exact: true })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Reviewed assistant card' })).toHaveCount(1);
  expect((await page.request.post(url + '/chat/confirm', { data: { token: proposal.confirmation_token } })).status()).toBe(409);
  const history = await (await page.request.get(url + '/history')).json();
  expect(history.items[0].source).toBe('assistant');
  expect(history.items[0].operation).toBe('create_card');
  await page.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('article', { name: 'Reviewed assistant card' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('article', { name: 'Reviewed assistant card' })).toHaveCount(1);
});

test('a real manual save invalidates a signed preview and discard leaves it unsaved', async ({ page }) => {
  const url = `/api/boards/${new URL(page.url()).searchParams.get('board')}`;
  const reply = page.waitForResponse(response => response.url().endsWith(`${url}/chat`) && response.request().method() === 'POST');
  await page.getByLabel('Message the assistant').fill('Synthetic: create a reviewed card');
  await page.getByRole('button', { name: 'Send message' }).click();
  const proposal = await (await reply).json() as { confirmation_token: string };
  await expect(page.getByRole('button', { name: 'Apply changes' })).toBeEnabled();
  const saved = await page.request.post(url + '/operations', { data: { operations: [{ type: 'rename_column', id: 'backlog', title: 'Manual winner', expected_version: 0 }] } });
  expect(saved.status()).toBe(200);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('button', { name: 'Apply changes' })).toBeDisabled();
  expect((await page.request.post(url + '/chat/confirm', { data: { token: proposal.confirmation_token } })).status()).toBe(409);
  await page.getByRole('button', { name: 'Discard proposal' }).click();
  const current = await (await page.request.get(url)).json();
  expect(current.board.columns[0].title).toBe('Manual winner');
  expect(current.board.columns.flatMap((column: { cards: unknown[] }) => column.cards)).toHaveLength(0);
});
