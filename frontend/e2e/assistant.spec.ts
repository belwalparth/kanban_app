import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';
import type { BoardState } from '../lib/board-api';

function deletion(state: BoardState) {
  return { reply: 'Review the proposed deletion.', updated: false, state, confirmation_token: 'synthetic-preview-token', proposal: {
    revision: state.revision, expires_in: 600, operations: [{ type: 'delete_card', id: 'card-1', expected_version: 0 }],
    changes: [{ action: 'delete_card', item: 'Draft onboarding', destructive: true, fields: [
      { name: 'Details', before: '<img src=x onerror=alert(1)> untrusted note', after: 'Deleted' },
    ] }],
  } };
}

test.beforeEach(async ({ page, boardStore }) => {
  await page.request.post('/api/auth/login', { data: { username: 'user', password: 'password' } });
  await page.route('**/api/boards/1/chat', route => route.fulfill({ json: deletion(boardStore.state) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Board assistant', exact: true }).click();
  await page.getByLabel('Message the assistant').fill('Delete onboarding');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('heading', { name: 'Review proposed changes' })).toBeVisible();
});

test('destructive preview stays unsaved, renders plain text and survives closing until discarded', async ({ page, boardStore }, testInfo) => {
  let confirmations = 0;
  await page.route('**/api/boards/1/chat/confirm', async route => { confirmations++; await route.fulfill({ status: 422 }); });
  await expect(page.getByRole('heading', { name: 'Review proposed changes' })).toBeFocused();
  await page.keyboard.press('Enter');
  expect(confirmations).toBe(0);
  await expect(page.getByRole('article', { name: 'Draft onboarding' })).toHaveCount(1);
  await expect(page.getByText(/This proposal deletes 1 card/)).toBeVisible();
  await expect(page.locator('.chat-proposal img')).toHaveCount(0);
  await expect(page.getByText('<img src=x onerror=alert(1)> untrusted note', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Board', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Delete Research analytics' })).toBeEnabled();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.screenshot({ path: testInfo.outputPath('assistant-review.png'), fullPage: true });
  await page.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: 'Board assistant', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review proposed changes' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Apply changes' })).toBeFocused();
  await page.getByRole('button', { name: 'Discard proposal' }).click();
  await expect(page.getByRole('combobox', { name: 'Board', exact: true })).toBeEnabled();
  await expect(page.getByLabel('Message the assistant')).toBeFocused();
  expect(boardStore.state.revision).toBe(0);
});

test('manual work invalidates a pending preview without applying or losing the request', async ({ page }) => {
  await page.getByRole('button', { name: 'Delete Research analytics' }).click();
  await expect(page.getByRole('button', { name: 'Apply changes' })).toBeDisabled();
  await expect(page.getByText(/The board changed since this preview/)).toBeVisible();
  await page.getByRole('button', { name: 'Revise request' }).click();
  await expect(page.getByLabel('Message the assistant')).toHaveValue('Delete onboarding');
  await expect(page.getByRole('article', { name: 'Draft onboarding' })).toHaveCount(1);
});

test('uncertain confirmation cannot be silently retried and requires board reload', async ({ page }) => {
  let confirmations = 0;
  await page.route('**/api/boards/1/chat/confirm', async route => { confirmations++; await route.abort(); });
  await page.getByRole('button', { name: 'Apply changes' }).click();
  await expect(page.getByRole('button', { name: 'Reload board' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply changes' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send again' })).toBeDisabled();
  await expect(page.getByLabel('Message the assistant')).toHaveValue('Delete onboarding');
  expect(confirmations).toBe(1);
  await page.getByRole('button', { name: 'Reload board' }).click();
  await expect(page.getByRole('button', { name: 'Send again' })).toBeEnabled();
});
