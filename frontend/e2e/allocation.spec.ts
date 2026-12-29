import { expect, test } from './fixtures';

test('assignee picker supports keyboard selection, initials and filters without losing hidden cards', async ({ page, boardStore }) => {
  boardStore.state.people = [{ user_id: 1, name: 'Alex Owner', role: 'owner' }, { user_id: 2, name: 'Sam Member', role: 'member' }];
  await page.request.post('/api/auth/login', { data: { username: 'user', password: 'password' } });
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit Draft onboarding' }).click();
  const owner = page.getByRole('checkbox', { name: 'Alex Owner (Owner)' });
  await owner.focus(); await owner.press('Space');
  await page.getByRole('checkbox', { name: 'Sam Member' }).check();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByLabel('Assigned to Alex Owner', { exact: true })).toHaveText('AO');
  await expect(page.getByLabel('Assigned to Sam Member', { exact: true })).toHaveText('SM');
  await page.getByLabel('Filter by assignee').selectOption('me');
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByLabel('Filter by assignee').selectOption('unassigned');
  await expect(page.getByRole('article')).toHaveCount(5);
  await page.getByLabel('Filter by assignee').selectOption('2');
  await page.getByRole('button', { name: 'Edit Draft onboarding' }).click();
  await page.getByRole('checkbox', { name: 'Sam Member' }).uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('article')).toHaveCount(0);
  await page.getByLabel('Filter by assignee').selectOption('all');
  await expect(page.getByRole('article')).toHaveCount(6);
  await expect(page.getByText('Your board is saved.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Assigned to Alex Owner', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Assigned to Sam Member', { exact: true })).toHaveCount(0);
});
