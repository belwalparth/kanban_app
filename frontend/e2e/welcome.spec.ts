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
  for (const [width, height] of [[320,568], [375,667], [393,851], [700,700], [768,1024], [1024,600], [1280,720], [1366,768], [1440,900], [844,390]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(height);
    await expect(signIn).toBeInViewport({ ratio: 1 });
  }
});

test('demo sign-in and callback errors fit without scrolling', async ({ page }) => {
  for (const google of [false, true]) {
    await page.route('**/api/auth/config', route => route.fulfill({ json: { google, demo: true } }));
    await page.goto('/?auth_error=invalid');
    await expect(page.getByRole('heading', { name: 'Sign in to Kanban' })).toBeVisible();
    for (const [width, height] of [[320,568], [393,851], [844,390], [1366,768]]) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(height);
      await expect(page.locator('.sign-in-card').getByRole('alert')).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeInViewport({ ratio: 1 });
    }
    await page.unroute('**/api/auth/config');
  }
});
