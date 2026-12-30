import { test, expect, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.skip(process.env.KANBAN_SHARING_E2E !== '1' || process.env.PLAYWRIGHT_BASE_URL !== 'http://localhost:8003', 'Requires the disposable multi-user fixture');
test('another member cannot be overwritten by undo and removal clears an open history panel', async ({ page, context, browser, baseURL }, testInfo) => {
  const all = JSON.parse(readFileSync('../.vercel/part20-sessions.json', 'utf8')) as Record<string, { id: number; cookie: Parameters<BrowserContext['addCookies']>[0][number] }>;
  const prefix = `history-${testInfo.project.name}`;
  await context.addCookies([all[`${prefix}-owner`].cookie]);
  const peer = await browser.newContext({ baseURL, viewport: page.viewportSize(), extraHTTPHeaders: { Origin: baseURL! } });
  try {
    await peer.addCookies([all[`${prefix}-first`].cookie]);
    const created = await (await page.request.post('/api/boards', { data: { name: `History conflict ${testInfo.project.name} ${Date.now()}` } })).json();
    const url = `/api/boards/${created.id}`;
    const invitation = await (await page.request.post(url + '/invitations', { data: { email: `${prefix}-first@example.test` } })).json();
    expect((await peer.request.post('/api/invitations/accept', { data: { token: invitation.link.split('#invite=')[1] } })).ok()).toBe(true);
    expect((await page.request.post(url + '/operations', { data: { operations: [{ type: 'create_card', id: 'shared-history', column_id: 'todo', title: 'Original task' }, { type: 'assign', id: 'shared-history', user_id: all[`${prefix}-first`].id, expected_version: 0 }] } })).ok()).toBe(true);
    const member = await peer.newPage(); await member.goto(`/?board=${created.id}`);
    await member.getByRole('button', { name: 'Edit Original task', exact: true }).click();
    await member.getByLabel('Title', { exact: true }).fill('Member edit');
    await member.getByRole('button', { name: 'Save changes' }).click();
    await expect(member.getByText('Your board is saved.', { exact: true })).toBeVisible();
    expect((await page.request.post(url + '/operations', { data: { operations: [{ type: 'update_card', id: 'shared-history', title: 'Owner edit', expected_version: 2 }] } })).ok()).toBe(true);
    await member.getByRole('button', { name: 'Board history', exact: true }).click();
    const history = member.getByRole('dialog', { name: 'Board history' });
    await history.getByRole('button', { name: 'Undo last change' }).click();
    await expect(history.getByRole('alert')).toContainText('changed since your action');
    expect((await (await page.request.get(url)).json()).board.columns[1].cards[0].title).toBe('Owner edit');
    expect((await page.request.delete(url + `/members/${all[`${prefix}-first`].id}`)).status()).toBe(204);
    await history.getByRole('button', { name: 'Refresh history' }).click();
    await expect(member.getByRole('dialog')).toHaveCount(0);
    await expect(member.getByRole('alert').filter({ hasText: 'Your access to this board has ended' })).toBeVisible();
    await expect(member.getByText('Owner edit', { exact: true })).toHaveCount(0);
  } finally { await peer.close(); }
});
