import { expect, Page, test } from '@playwright/test';

const REVIEWS = 'http://localhost:8081/finance/reviews';

// The Applet opens the Review that was edited last, whichever test did that. So everything that saves
// Reviews is in this file, whose tests run one after another, and each starts without any.
test.beforeEach(async ({ request }) => {
  const reviews: { id: number }[] = await (await request.get(REVIEWS)).json();
  for (const { id } of reviews) await request.delete(`${REVIEWS}/${id}`);
});

const button = (page: Page, name: string) =>
  page.getByRole('main').getByRole('button', { name, exact: true });
const step = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Steps' }).getByRole('button', { name, exact: true });
const picker = (page: Page) => page.getByLabel('Review', { exact: true });
const picked = (page: Page) => picker(page).locator('option:checked');
const saved = (page: Page) => page.getByText('Saved', { exact: true });
const bucketRow = (page: Page, name: string) => page.getByRole('row', { name });

async function create(page: Page, start: string, end: string) {
  await page.getByLabel('Start month').fill(start);
  await page.getByLabel('End month').fill(end);
  await button(page, 'Create Review').click();
  await expect(saved(page)).toBeVisible();
}

async function openNew(page: Page) {
  await page.goto('/finance');
  await create(page, '2026-01', '2026-02');
}

/** The only Review, as the backend has it. */
async function stored(page: Page) {
  const [{ id }] = await (await page.request.get(REVIEWS)).json();
  return (await page.request.get(`${REVIEWS}/${id}`)).json();
}

test('creates a Review, fills in its Steps and finds it again', async ({ page }) => {
  await openNew(page);
  await expect(picked(page)).toHaveText('Review 2026-01 to 2026-02');

  // By keyboard from here: the title of the Step has the focus, so its first field comes next.
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Checking')).toBeFocused();
  await page.keyboard.type('1000.50');
  await page.keyboard.press('Tab');
  await page.keyboard.type('-20.25');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Checking')).toHaveValue('$1,001');
  await expect(page.getByLabel('Savings')).toHaveValue('-$20');
  await button(page, 'Next').click();
  await page.getByLabel('Credit cards').fill('0');
  await button(page, 'Next').click();
  await expect(page.getByText('$980')).toHaveCount(2);
  await button(page, 'Next').click();
  await page.getByLabel('Actual for Gas').fill('75.10');
  await button(page, 'Next').click();
  await page.getByLabel('Include bank statements').check();
  await page.getByLabel('Include credit card purchases').check();
  await button(page, 'Next').click();
  await page.getByRole('textbox', { name: 'Notes' }).fill('Two\nlines');
  await button(page, 'Next').click();
  for (const title of ['Assets', 'Liabilities', 'Net Worth', 'Buckets', 'Checklist', 'Notes']) {
    await expect(step(page, `${title}, done`)).toBeVisible();
  }
  await expect(step(page, 'Summary')).toHaveAttribute('aria-current', 'step');
  await expect(bucketRow(page, 'Gas')).toContainText('$75');
  await expect(page.getByText('Two\nlines')).toBeVisible();
  await expect(saved(page)).toBeVisible();

  // Everything is saved, so reloading asks nothing. An unexpected dialog would be dismissed.
  await page.reload();
  await expect(step(page, 'Notes, done')).toBeVisible();
  await expect(page.getByLabel('Checking')).toHaveValue('$1,001');
  await page.getByLabel('Checking').focus();
  await expect(page.getByLabel('Checking')).toHaveValue('1000.50');
  await step(page, 'Checklist, done').click();
  await expect(page.getByLabel('Include bank statements')).toBeChecked();
});

test('renames, switches and deletes Reviews', async ({ page }) => {
  await openNew(page);
  await page.getByLabel('Checking').fill('5');
  await button(page, 'New Review').click();
  await create(page, '2026-03', '2026-03');
  await expect(page.getByLabel('Checking')).toHaveValue('');

  await button(page, 'Change name or months').click();
  await page.getByLabel('End month').fill('2026-02');
  await button(page, 'Change').click();
  await expect(page.getByText('The end month can’t be before the start month.')).toBeVisible();
  await page.getByLabel('End month').fill('2026-05');
  await page.getByLabel('Review name').fill('Spring');
  await page.keyboard.press('Enter');
  await expect(picked(page)).toHaveText('Spring (2026-03 to 2026-05)');

  await picker(page).selectOption('Review 2026-01 to 2026-02');
  await expect(page.getByLabel('Checking')).toHaveValue('$5');
  await page.getByLabel('Checking').fill('6');
  await expect(saved(page)).toBeVisible();

  // The one that was edited last, not the one created last.
  await page.reload();
  await expect(picked(page)).toHaveText('Review 2026-01 to 2026-02');

  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Delete').click();
  await expect(picked(page)).toHaveText('Spring (2026-03 to 2026-05)');
  page.once('dialog', (dialog) => dialog.accept());
  await button(page, 'Delete').click();
  await expect(button(page, 'Create Review')).toBeVisible();
});

test('compares Actuals to Targets for all the months, also in Summary', async ({ page }) => {
  await openNew(page);
  // Targets can't be edited on the Site yet.
  const { id, ...review } = await stored(page);
  review.buckets[0].target = '100.10';
  review.buckets[1].target = '50';
  await page.request.put(`${REVIEWS}/${id}`, { data: review });
  await page.reload();
  await step(page, 'Buckets').click();
  await page.getByLabel('Actual for Groceries').fill('200.20');
  await page.getByLabel('Actual for Gas').fill('100.01');
  await page.getByLabel('Actual for Restaurants').fill('10');
  await page.keyboard.press('Tab');
  for (const title of ['Buckets, done', 'Summary']) {
    await step(page, title).click();
    await expect(bucketRow(page, 'Groceries')).toContainText('Within Target');
    await expect(bucketRow(page, 'Gas')).toContainText('Over Target');
    await expect(bucketRow(page, 'Gas').getByRole('cell').nth(1)).toHaveText('$100');
    await expect(bucketRow(page, 'Restaurants')).not.toContainText(/(Within|Over) Target/);
  }
  await expect(saved(page)).toBeVisible();
  expect((await stored(page)).buckets[1]).toEqual({
    name: 'Gas',
    target: '50.00',
    actual: '100.01',
  });
});

test('shows an error for a pasted amount that is not valid, and saves the rest', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openNew(page);
  const paste = async (label: string, text: string) => {
    await page.evaluate((copied) => navigator.clipboard.writeText(copied), text);
    await page.getByLabel(label).focus();
    await page.keyboard.press('ControlOrMeta+v');
  };
  await page.getByLabel('Investments').pressSequentially('1x2e3');
  await expect(page.getByLabel('Investments')).toHaveValue('123');
  await paste('Checking', 'about 5');
  await expect(page.getByRole('alert')).toContainText('Enter an amount such as 1234.56 or -20.');
  await paste('Savings', '$1,234.56');
  await page.keyboard.press('Tab');
  await expect(saved(page)).toBeVisible();
  expect((await stored(page)).assets.map(({ amount }: { amount: string }) => amount)).toEqual([
    null,
    '1234.56',
    '123.00',
  ]);
});

test('keeps the entries when saving fails, and retries', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 });
  await openNew(page);
  await page.route(`${REVIEWS}/*`, (route) => route.abort());
  await page.getByLabel('Investments').fill('5');
  await expect(page.getByRole('alert')).toContainText('Couldn’t save');
  await expect(button(page, 'Retry')).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Investments')).toHaveValue('5');

  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    return dialog.dismiss();
  });
  await page.reload({ timeout: 2000 }).catch(() => {});
  expect(asked).toEqual(['beforeunload']);

  await page.unroute(`${REVIEWS}/*`);
  await button(page, 'Retry').click();
  await expect(saved(page)).toBeVisible();
  expect((await stored(page)).assets[2].amount).toBe('5.00');
});

test('saves as new a Review that was deleted in another tab', async ({ page, context }) => {
  await openNew(page);
  const other = await context.newPage();
  await other.goto('/finance');
  other.once('dialog', (dialog) => dialog.accept());
  await button(other, 'Delete').click();
  await expect(button(other, 'Create Review')).toBeVisible();

  await page.getByLabel('Checking').fill('5');
  await expect(page.getByRole('alert')).toContainText('no longer exists');
  await button(page, 'Save as new').click();
  await expect(saved(page)).toBeVisible();
  expect((await stored(page)).assets[0].amount).toBe('5.00');
});

test('saves the last keystrokes when going elsewhere at once', async ({ page }) => {
  await openNew(page);
  await page.getByLabel('Checking').pressSequentially('12.34');
  // Asks if the save takes longer than the click.
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('navigation').getByRole('link', { name: 'Punsite' }).click();
  await expect(page).toHaveURL('/punsite');
  await page.getByRole('navigation').getByRole('link', { name: 'Finance Review' }).click();
  await expect(page.getByLabel('Checking')).toHaveValue('$12');
});

test('saves what is typed while another Review opens', async ({ page }) => {
  await openNew(page);
  await button(page, 'New Review').click();
  await create(page, '2026-03', '2026-03');
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`${REVIEWS}/*`, async (route) => {
    if (route.request().method() === 'GET') await held;
    await route.continue();
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));

  await picker(page).selectOption('Review 2026-01 to 2026-02');
  await page.getByLabel('Checking').pressSequentially('12.3');
  answer();
  await expect(picked(page)).toHaveText('Review 2026-01 to 2026-02');
  await expect(page.getByLabel('Checking')).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'Assets' })).toBeFocused();

  await picker(page).selectOption('Review 2026-03 to 2026-03');
  await expect(page.getByLabel('Checking')).toHaveValue('$12');
  expect(errors).toEqual([]);
});

test('leaves room on a phone for the Step, also when saving fails', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openNew(page);
  const top = async (title: string) =>
    (await page.getByRole('heading', { name: title, exact: true }).first().boundingBox())!.y;
  for (const title of ['Net Worth', 'Notes', 'Checklist', 'Buckets', 'Assets']) {
    await page.evaluate(() => scrollTo(0, 0));
    await step(page, title).click();
    expect(await top(title), title).toBeLessThan(100);
    expect(await top(title), title).toBeGreaterThanOrEqual(0);
  }

  // Filled in without choosing a Step first, so the list still takes up most of the screen.
  await page.reload();
  await expect(page.getByLabel('Investments')).toBeVisible();
  await page.route(`${REVIEWS}/*`, (route) => route.abort());
  await page.getByLabel('Investments').fill('5');
  await expect(button(page, 'Retry')).toBeInViewport({ ratio: 1 });
  const field = (await page.getByLabel('Investments').boundingBox())!;
  const message = (await page.getByRole('alert').boundingBox())!;
  expect(field.y).toBeGreaterThan(0);
  expect(field.y + field.height).toBeLessThan(message.y);
  await page.unroute(`${REVIEWS}/*`);
  await button(page, 'Retry').click();
  await expect(saved(page)).toBeVisible();
});

test('fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openNew(page);
  await button(page, 'Change name or months').click();
  await page.getByLabel('Review name').fill('x'.repeat(150));
  await button(page, 'Change').click();
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  for (const title of ['Assets', 'Net Worth', 'Buckets', 'Checklist', 'Notes', 'Summary']) {
    await step(page, title).click();
    expect(await width(), title).toBe(375);
    if (title !== 'Buckets') continue;
    await page.getByLabel('Actual for Gas').fill('9999999999999.99');
    expect(await width(), 'a long amount').toBe(375);
    // The labels stand in for the column headers, which are only there for screen readers.
    await expect(bucketRow(page, 'Gas').getByRole('cell')).toHaveCount(3);
  }
});
