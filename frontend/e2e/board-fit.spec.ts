import { test, expect } from './fixtures';

test('board and assistant fit every viewport without horizontal scrolling', async ({ page }, testInfo) => {
  await page.request.post('/api/auth/login', { data: { username: 'user', password: 'password' } });
  await page.goto('/');
  await expect(page.getByRole('article')).toHaveCount(6);
  await page.getByRole('button', { name: 'Board assistant' }).click();
  for (const width of [320, 393, 700, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await page.getByRole('region', { name: 'Kanban columns' }).evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    const lanes = await page.locator('.column').evaluateAll(elements => elements.map(element => {
      const { left, right, top } = element.getBoundingClientRect();
      return { left, right, top };
    }));
    for (const lane of lanes) { expect(lane.left).toBeGreaterThanOrEqual(0); expect(lane.right).toBeLessThanOrEqual(width); }
    if (width > 700) expect(new Set(lanes.map(lane => lane.top)).size).toBe(1);
    else expect(new Set(lanes.map(lane => lane.top)).size).toBe(5);
    if (width <= 700) {
      const columns = (await page.getByRole('region', { name: 'Kanban columns' }).boundingBox())!;
      const assistant = (await page.getByRole('complementary', { name: 'Board assistant' }).boundingBox())!;
      expect(assistant.y).toBeGreaterThanOrEqual(columns.y + columns.height);
    }
  }
  await page.setViewportSize({ width: 393, height: 851 });
  await page.getByRole('combobox', { name: 'View column', exact: true }).selectOption('done');
  await expect(page.getByRole('region', { name: 'Done column' })).toBeInViewport();
  await page.getByRole('region', { name: 'Backlog column' }).scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'Move Draft onboarding' }).click();
  await page.getByLabel('Destination column').selectOption('done');
  await page.getByRole('button', { name: 'Move card', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Done column' }).getByRole('article', { name: 'Draft onboarding' })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: testInfo.outputPath('board-without-overflow.png'), fullPage: true });
});
