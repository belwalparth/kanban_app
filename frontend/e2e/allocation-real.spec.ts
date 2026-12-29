import { test, expect, type BrowserContext } from '@playwright/test';
import { readFileSync } from 'node:fs';

test.skip(process.env.KANBAN_SHARING_E2E !== '1' || process.env.PLAYWRIGHT_BASE_URL !== 'http://localhost:8003', 'Requires the disposable sharing fixture on localhost:8003');

test('real members assign cards, removal clears assignments, ownership transfers and the new owner deletes', async ({ page, context, browser, baseURL }, testInfo) => {
  const allSessions = JSON.parse(readFileSync('../.vercel/part20-sessions.json', 'utf8')) as Record<string, { id: number; cookie: Parameters<BrowserContext['addCookies']>[0][number] }>;
  const namespace = `allocation-${testInfo.project.name}`;
  const sessions = Object.fromEntries(['owner', 'first', 'second'].map(role => [role, allSessions[`${namespace}-${role}`]]));
  await context.addCookies([sessions.owner.cookie]);
  const first = await browser.newContext({ baseURL, viewport: page.viewportSize(), extraHTTPHeaders: { Origin: baseURL! } });
  const second = await browser.newContext({ baseURL, viewport: page.viewportSize(), extraHTTPHeaders: { Origin: baseURL! } });
  try {
    await first.addCookies([sessions.first.cookie]); await second.addCookies([sessions.second.cookie]);
    const name = `Allocation ${testInfo.project.name} ${Date.now()}`;
    const created = await page.request.post('/api/boards', { data: { name } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    for (const [who, member] of [['first', first], ['second', second]] as const) {
      const invitation = await (await page.request.post(`/api/boards/${id}/invitations`, { data: { email: `${namespace}-${who}@example.test` } })).json();
      expect((await member.request.post('/api/invitations/accept', { data: { token: invitation.link.split('#invite=')[1] } })).status()).toBe(200);
    }
    await page.goto(`/?board=${id}`);
    await page.getByRole('button', { name: 'Add card to To do' }).click();
    await page.getByLabel('Title', { exact: true }).fill('Shared assignment');
    await page.getByRole('checkbox', { name: 'Test first', exact: true }).check();
    await page.getByRole('button', { name: 'Create card', exact: true }).click();
    await expect(page.getByLabel('Assigned to Test first', { exact: true })).toBeVisible();
    const memberPage = await first.newPage();
    await memberPage.goto(`/?board=${id}`);
    const state = await (await first.request.get(`/api/boards/${id}`)).json();
    expect(JSON.stringify(state.people)).not.toContain('@');
    await memberPage.getByRole('button', { name: 'Edit Shared assignment', exact: true }).click();
    await memberPage.getByRole('checkbox', { name: 'Test second', exact: true }).check();
    await memberPage.getByRole('button', { name: 'Save changes' }).click();
    await memberPage.getByLabel('Filter by assignee').selectOption('me');
    await expect(memberPage.getByRole('article')).toHaveCount(1);
    await page.getByRole('button', { name: 'Share board' }).click();
    const memberRow = page.getByRole('listitem').filter({ hasText: `${namespace}-first@example.test` }).filter({ has: page.getByRole('button', { name: /^(Remove member|Confirm removal)$/ }) });
    await memberRow.getByRole('button', { name: 'Remove member' }).click();
    await memberRow.getByRole('button', { name: 'Confirm removal' }).click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByLabel('Assigned to Test first', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Assigned to Test second', { exact: true })).toBeVisible();
    expect((await first.request.get(`/api/boards/${id}`)).status()).toBe(404);
    await page.getByRole('button', { name: 'Board settings' }).click();
    await page.getByLabel('New owner').selectOption(String(sessions.second.id));
    await page.getByRole('button', { name: 'Transfer ownership', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm transfer' }).click();
    await expect(page.getByText('Ownership transferred. You are now a member.')).toBeVisible();
    await page.getByRole('button', { name: 'Board settings' }).click();
    await page.getByRole('button', { name: 'Leave board', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm leave board' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect((await page.request.get(`/api/boards/${id}`)).status()).toBe(404);
    const newOwner = await second.newPage();
    await newOwner.goto(`/?board=${id}`);
    await newOwner.getByRole('button', { name: 'Board settings' }).click();
    await newOwner.getByRole('button', { name: 'Delete board', exact: true }).click();
    await expect(newOwner.getByRole('heading', { name: `Settings for ${name}` })).toBeVisible();
    expect((await second.request.get(`/api/boards/${id}`)).status()).toBe(200);
    await newOwner.getByRole('button', { name: 'Confirm delete board' }).click();
    await expect(newOwner.getByRole('dialog')).toHaveCount(0);
    expect((await second.request.get(`/api/boards/${id}`)).status()).toBe(404);
  } finally { await first.close(); await second.close(); }
});
