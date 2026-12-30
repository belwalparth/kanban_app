import { test, expect } from './fixtures';
import AxeBuilder from '@axe-core/playwright';

test.beforeEach(async ({ page }) => {
  await page.request.post('/api/auth/login', { data: { username: 'user', password: 'password' } });
  await page.goto('/'); await expect(page.getByRole('article')).toHaveCount(6);
});

test('search and precise Move to preserve hidden cards and their order', async ({ page, boardStore }) => {
  boardStore.state.board.columns[0].cards[0].id = 'column:todo';
  await expect(page.getByText('Your board is saved.', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('searchbox', { name: 'Search cards' }).fill('onboarding');
  await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Move Draft onboarding' }).click();
  await page.getByLabel('Position', { exact: true }).selectOption('bottom');
  await page.getByRole('button', { name: 'Move card', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Search cards' }).clear();
  await expect(page.getByRole('article')).toHaveCount(6);
  await expect.poll(() => boardStore.state.board.columns[0].cards.map(card => card.id)).toEqual(['card-2', 'column:todo']);
});

test('keyboard dragging reorders within a column and Escape cancels', async ({ page, boardStore }) => {
  const handle = page.getByRole('button', { name: 'Drag Draft onboarding' });
  const pickUp = async () => { await expect(handle).toBeEnabled(); await handle.focus(); await page.keyboard.press('Space'); await expect(page.locator('.card-dragging')).toHaveCount(1); await page.evaluate(() => new Promise(requestAnimationFrame)); };
  await pickUp(); await page.keyboard.press('ArrowDown'); await expect(page.locator('[data-column="backlog"] .insert-end')).toHaveCount(1); await page.keyboard.press('Space');
  await expect.poll(() => boardStore.state.board.columns[0].cards.map(card => card.id)).toEqual(['card-2', 'card-1']);
  await expect(page.locator('.card-dragging')).toHaveCount(0);
  await pickUp(); await page.keyboard.press('ArrowUp'); await expect(page.locator('[data-column="backlog"] .insert-before')).toHaveCount(1); await page.keyboard.press('Escape');
  expect(boardStore.state.board.columns[0].cards.map(card => card.id)).toEqual(['card-2', 'card-1']);
  await expect(page.locator('.card-dragging')).toHaveCount(0);
  await pickUp(); await page.keyboard.press('ArrowRight'); await expect(page.locator('[data-column="todo"] .insert-before,[data-column="todo"] .insert-end')).toHaveCount(1); await page.keyboard.press('Space');
  await expect.poll(() => boardStore.state.board.columns[1].cards.some(card => card.id === 'card-1')).toBe(true);
});

test('mouse or touch handle dragging drops at an exact position', async ({ page, context, isMobile, boardStore }) => {
  const handle = page.getByRole('button', { name: 'Drag Draft onboarding' });
  const target = page.getByRole('article', { name: 'Research analytics' });
  await page.locator('[data-column="backlog"] .card-list').evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const a = (await handle.boundingBox())!, b = (await target.boundingBox())!;
  expect(a.y).toBeGreaterThanOrEqual(0);
  expect(b.y + b.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  const start = { x: a.x + a.width / 2, y: a.y + a.height / 2 }, end = { x: b.x + b.width / 2, y: b.y + b.height - 3 };
  if (isMobile) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...start, id: 1 }] });
    for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + (end.x - start.x) * i / 12, y: start.y + (end.y - start.y) * i / 12, id: 1 }] });
    await expect(page.locator('[data-column="backlog"] .insert-end')).toHaveCount(1);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach();
  } else {
    await page.mouse.move(start.x, start.y); await page.mouse.down(); await page.mouse.move(start.x + 8, start.y + 8); await page.mouse.move(end.x, end.y, { steps: 12 });
    await expect(page.locator('[data-column="backlog"] .insert-end')).toHaveCount(1);
    await page.mouse.up();
  }
  await expect.poll(() => boardStore.state.board.columns[0].cards.map(card => card.id)).toEqual(['card-2', 'card-1']);
});

test('dirty drafts require confirmation and the assistant leaves the board interactive', async ({ page }) => {
  await page.getByRole('button', { name: 'Board assistant' }).click();
  await expect(page.getByRole('complementary', { name: 'Board assistant' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit Draft onboarding' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Unsaved draft');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('alertdialog', { name: 'Discard unsaved changes?' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Unsaved draft');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByRole('article', { name: 'Draft onboarding' })).toBeVisible();
});

test('a delayed save leaves other cards editable and rollback preserves another successful save', async ({ page, boardStore }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let first = true;
  await page.route('**/api/boards/1/operations', async route => {
    if (!first) return route.fallback();
    first = false; await gate; await route.fulfill({ status: 500, json: { detail: 'Failed' } });
  });
  try {
    await page.getByRole('button', { name: 'Edit Draft onboarding' }).click();
    await page.getByLabel('Title', { exact: true }).fill('First save');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Edit Design sprint plan' }).click();
    await page.getByLabel('Title', { exact: true }).fill('Second save');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(() => boardStore.state.board.columns[1].cards[0].title).toBe('Second save');
    release();
    const editor = page.getByRole('dialog', { name: 'Edit card' });
    await expect(editor.getByRole('alert')).toContainText("Couldn't save");
    await expect(page.getByLabel('Title', { exact: true })).toHaveValue('First save');
    expect(boardStore.state.board.columns[0].cards[0].title).toBe('Draft onboarding');
    expect(boardStore.state.board.columns[1].cards[0].title).toBe('Second save');
  } finally { release(); }
});

test('sequence refresh preserves an edited draft and pauses while hidden', async ({ page, boardStore }) => {
  let checks = 0;
  await page.route('**/api/boards/1/sequence', route => { checks++; return route.fulfill({ json: { revision: boardStore.state.revision } }); });
  await page.getByRole('button', { name: 'Edit Draft onboarding' }).click();
  await page.getByLabel('Title', { exact: true }).fill('Keep my draft');
  boardStore.state.board.columns[1].cards[0].title = 'Teammate update'; boardStore.state.revision++;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('article', { name: 'Teammate update' })).toHaveCount(1);
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Keep my draft');
  const before = checks;
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.install(); await page.clock.runFor(5500);
  expect(checks).toBe(before);
});

test('board, assistant and editor meet WCAG A/AA checks with readable type', async ({ page }, testInfo) => {
  const scan = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations).toEqual([]);
  await scan();
  expect(await page.getByRole('article').first().evaluate(element => parseFloat(getComputedStyle(element.querySelector('.card-details')!).fontSize))).toBeGreaterThanOrEqual(14);
  await page.screenshot({ path: testInfo.outputPath('redesign-board.png'), fullPage: true });
  await page.getByRole('button', { name: 'Board assistant' }).click(); await scan();
  await page.getByRole('button', { name: 'Edit Draft onboarding' }).click(); await scan();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});
