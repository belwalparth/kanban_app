import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';

test('welcome keeps Google sign-in accessible at narrow and desktop widths', async ({ page }, testInfo) => {
  await page.route('**/api/auth/config', route => route.fulfill({ json: { google: true, demo: false } }));
  await page.goto('/');
  const signIn = page.getByRole('link', { name: 'Continue with Google' });
  await expect(signIn).toBeVisible();
  await expect(signIn).toHaveAttribute('href', '/api/auth/google/start');
  await expect(page.getByRole('heading', { name: 'Sign in to Kanban' })).toBeVisible();
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0);
  expect(await page.locator('main').ariaSnapshot()).not.toContain('Sketch the');
  await page.keyboard.press('Tab');
  await expect(signIn).toBeFocused();
  expect((await signIn.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('welcome.png'), fullPage: true });
  for (const width of [320, 700, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(signIn).toBeVisible();
  }
});
