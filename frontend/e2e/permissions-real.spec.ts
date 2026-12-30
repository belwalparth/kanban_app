import { test, expect, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.skip(process.env.KANBAN_SHARING_E2E !== '1' || process.env.PLAYWRIGHT_BASE_URL !== 'http://localhost:8003', 'Requires disposable multi-user fixture');

test('Viewer reads history; Member self-assigns and an open editor loses write controls on demotion', async ({ page, context, browser, baseURL }, testInfo) => {
  const all = JSON.parse(readFileSync('../.vercel/part20-sessions.json', 'utf8')) as Record<string, { id: number; cookie: Parameters<BrowserContext['addCookies']>[0][number] }>;
  const prefix = `allocation-${testInfo.project.name}`;
  await context.addCookies([all[`${prefix}-owner`].cookie]);
  const memberContext = await browser.newContext({ baseURL, viewport: page.viewportSize(), extraHTTPHeaders: { Origin: baseURL! } });
  const viewerContext = await browser.newContext({ baseURL, viewport: page.viewportSize(), extraHTTPHeaders: { Origin: baseURL! } });
  try {
    await memberContext.addCookies([all[`${prefix}-first`].cookie]);
    await viewerContext.addCookies([all[`${prefix}-second`].cookie]);
    const created = await page.request.post('/api/boards', { data: { name: `Permissions ${testInfo.project.name} ${Date.now()}` } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const url = `/api/boards/${id}`;
    for (const [who, role, session] of [['first', 'member', memberContext], ['second', 'viewer', viewerContext]] as const) {
      const invite = await page.request.post(url + '/invitations', { data: { email: `${prefix}-${who}@example.test`, role } });
      expect(invite.status()).toBe(201);
      expect((await session.request.post('/api/invitations/accept', { data: { token: (await invite.json()).link.split('#invite=')[1] } })).status()).toBe(200);
    }
    expect((await page.request.post(url + '/operations', { data: { operations: [{ type: 'create_card', id: 'owner-card', title: 'Owner task', column_id: 'todo' }] } })).status()).toBe(200);
    const viewer = await viewerContext.newPage(); await viewer.goto(`/?board=${id}`);
    await expect(viewer.locator('.board-role')).toHaveText('Viewer');
    await expect(viewer.getByRole('button', { name: 'Add card', exact: true })).toBeDisabled();
    await expect(viewer.getByRole('button', { name: 'Edit Owner task', exact: true })).toBeDisabled();
    await expect(viewer.getByRole('button', { name: 'Delete Owner task', exact: true })).toBeDisabled();
    await viewer.getByRole('button', { name: 'View history for Owner task' }).click();
    await expect(viewer.getByRole('dialog')).toContainText('Created card');
    await viewer.getByRole('button', { name: 'Close history' }).click();
    expect((await viewerContext.request.post(url + '/operations', { data: { operations: [{ type: 'update_card', id: 'owner-card', expected_version: 0, title: 'Bypass' }] } })).status()).toBe(403);
    const member = await memberContext.newPage(); await member.goto(`/?board=${id}`);
    await expect(member.getByRole('button', { name: 'Add card to Done' })).toBeDisabled();
    await member.getByRole('button', { name: 'Edit Owner task', exact: true }).click();
    await expect(member.getByLabel('Title', { exact: true })).toBeDisabled();
    await member.getByRole('checkbox', { name: 'Test first', exact: true }).check();
    await member.getByRole('button', { name: 'Save changes' }).click();
    await expect(member.getByLabel('Assigned to Test first', { exact: true })).toBeVisible();
    await member.getByRole('button', { name: 'Edit Owner task', exact: true }).click();
    await expect(member.getByLabel('Title', { exact: true })).toBeEnabled();
    await member.getByLabel('Title', { exact: true }).fill('Retain my draft');
    expect((await page.request.patch(url + `/members/${all[`${prefix}-first`].id}`, { data: { role: 'viewer' } })).status()).toBe(200);
    await member.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(member.getByLabel('Title', { exact: true })).toBeDisabled();
    await expect(member.getByLabel('Title', { exact: true })).toHaveValue('Retain my draft');
    await expect(member.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect((await memberContext.request.get(url + '/cards/owner-card')).status()).toBe(200);
    const card = await (await memberContext.request.get(url + '/cards/owner-card')).json();
    expect(card.assignee_ids).toEqual([]); expect(card.title).toBe('Owner task');
    expect(await member.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.goto(`/?board=${id}`);
    await page.getByRole('button', { name: 'Edit Owner task', exact: true }).click();
    await page.getByLabel('Title', { exact: true }).fill('Owner revision');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('article', { name: 'Owner revision' })).toBeVisible();
    await page.getByRole('button', { name: 'View history for Owner revision' }).click();
    const event = page.getByRole('dialog').getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Created card', exact: true }) });
    await event.getByRole('button', { name: 'Restore these values' }).click();
    await expect(page.getByText('Earlier card values restored.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close history' }).click();
    await expect(page.getByRole('article', { name: 'Owner task' })).toBeVisible();
  } finally { await memberContext.close(); await viewerContext.close(); }
});
