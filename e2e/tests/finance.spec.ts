import { expect, Page, test } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { read, utils, write } from 'xlsx';
import { watchLibraries } from './libraries.js';

const REVIEWS = 'http://localhost:8081/finance/reviews';
const BACKUPS = 'http://localhost:8081/backups';
const MAPPINGS = 'http://localhost:8081/finance/csv-mappings';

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
const row = (page: Page, name: string) => page.getByRole('group', { name, exact: true });
const nameField = (page: Page, name: string) => row(page, name).getByRole('textbox').first();
const target = (page: Page, name: string) => row(page, name).getByLabel('Monthly Target');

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
  await expect(row(page, 'Gas')).toContainText('$75');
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
  await step(page, 'Buckets').click();
  await button(page, 'Edit Buckets').click();
  await target(page, 'Groceries').fill('100.10');
  await target(page, 'Gas').fill('50');
  await button(page, 'Done').click();
  await page.getByLabel('Actual for Groceries').fill('200.20');
  await page.getByLabel('Actual for Gas').fill('100.01');
  await page.getByLabel('Actual for Restaurants').fill('10');
  await page.keyboard.press('Tab');
  await expect(saved(page)).toBeVisible();
  for (const title of ['Buckets, done', 'Summary']) {
    // What is compared comes from the backend.
    await page.reload();
    await step(page, title).click();
    await expect(row(page, 'Groceries')).toContainText('Within Target');
    await expect(row(page, 'Gas')).toContainText('Over Target');
    await expect(row(page, 'Gas').getByRole('definition').nth(1)).toHaveText('$100');
    await expect(row(page, 'Restaurants')).not.toContainText(/(Within|Over) Target/);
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
    await expect(row(page, 'Gas').getByRole('definition')).toHaveCount(3);
  }
});

test('edits the Steps by keyboard, and keeps what was filled in', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await openNew(page);
  await page.getByLabel('Investments').fill('7');
  await button(page, 'Edit Assets').click();
  await expect(row(page, 'Assets')).toBeFocused();

  // Typed without waiting, so that a keystroke that comes too early would be lost.
  const inRow = (name: string, label: string) =>
    row(page, name).getByRole('button', { name: label, exact: true }).first();
  await inRow('Investments', 'Move up').focus();
  for (const key of ['Enter', 'Enter', 'Enter']) await page.keyboard.press(key);
  await expect(inRow('Investments', 'Move up')).toBeFocused();
  await expect(inRow('Investments', 'Move up')).toHaveAttribute('aria-disabled', 'true');
  await button(page, 'Add Asset').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Piggy bank');
  await button(page, 'Add Checklist').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('After');
  await button(page, 'Add Item').last().focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Sample reminder');
  await inRow('Notes', 'Remove').focus();
  await page.keyboard.press('Enter');
  await expect(inRow('After', 'Remove')).toBeFocused();
  await expect(saved(page)).toBeVisible();

  const review = await stored(page);
  expect(review.assets).toEqual([
    { name: 'Investments', amount: '7.00' },
    { name: 'Checking', amount: null },
    { name: 'Savings', amount: null },
    { name: 'Piggy bank', amount: null },
  ]);
  expect(review.steps.map(({ title }: { title: string }) => title).slice(4)).toEqual([
    'Checklist',
    'After',
    'Summary',
  ]);

  await button(page, 'Done').click();
  await expect(page.getByRole('heading', { name: 'Assets', exact: true })).toBeVisible();
  await expect(button(page, 'Edit Assets')).toBeFocused();
  await expect(page.getByLabel('Investments')).toHaveValue('$7');
  expect(errors).toEqual([]);
});

test('asks before removing data, and explains names that can’t be saved', async ({ page }) => {
  await openNew(page);
  await page.getByLabel('Savings').fill('5');
  await button(page, 'Edit Assets').click();
  const remove = row(page, 'Savings').getByRole('button', { name: 'Remove' });
  const asked: string[] = [];
  page.once('dialog', (dialog) => {
    asked.push(dialog.message());
    return dialog.dismiss();
  });
  await remove.click();
  expect(asked[0]).toContain('$5.00');
  page.once('dialog', (dialog) => dialog.accept());
  await remove.click();
  await expect(row(page, 'Savings')).toHaveCount(0);

  await nameField(page, 'Gas').fill('GROCERIES');
  await expect(page.getByRole('alert')).toContainText('Another Bucket has this name.');
  await nameField(page, 'GROCERIES').fill('İ');
  await nameField(page, 'Restaurants').fill('i');
  await expect(page.getByRole('alert')).toContainText('can’t tell the names of two Buckets apart');
  await nameField(page, 'i').fill('Eating out');
  await expect(saved(page)).toBeVisible();
  const { assets, buckets } = await stored(page);
  expect(assets.length).toBe(2);
  expect(buckets.map(({ name }: { name: string }) => name)).toEqual([
    'Groceries',
    'İ',
    'Eating out',
    'Merchandise',
  ]);
});

test('edits the Steps on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openNew(page);
  await step(page, 'Buckets').click();
  await button(page, 'Edit Buckets').click();
  await expect(nameField(page, 'Buckets')).toBeInViewport({ ratio: 1 });
  await expect(button(page, 'Done')).toBeInViewport({ ratio: 1 });
  const [up, remove] = ['Move up', 'Remove'].map((name) =>
    row(page, 'Gas').getByRole('button', { name }),
  );
  expect((await remove.boundingBox())!.y).toBe((await up.boundingBox())!.y);
  await up.click();
  await target(page, 'Gas').fill('9999999999999.99');
  await nameField(page, 'Merchandise').fill('x'.repeat(150));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await button(page, 'Done').click();
  await expect(page.getByRole('heading', { name: 'Buckets', exact: true })).toBeVisible();
  await expect(saved(page)).toBeVisible();
  expect((await stored(page)).buckets[0]).toMatchObject({
    name: 'Gas',
    target: '9999999999999.99',
  });
});

test('keeps the place on Edit Steps when Retry works', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openNew(page);
  await button(page, 'Edit Steps').click();
  await page.route(`${REVIEWS}/*`, (route) => route.abort());
  await nameField(page, 'Merchandise').fill('Pets');
  await expect(button(page, 'Retry')).toBeVisible();
  const place = async () => (await nameField(page, 'Pets').boundingBox())!.y;
  const before = await place();
  await page.unroute(`${REVIEWS}/*`);
  await button(page, 'Retry').click();
  await expect(saved(page)).toBeVisible();
  await expect(button(page, 'Done')).toBeFocused();
  expect(await place()).toBe(before);
});

/** Made up. "Sample shop" is only in the file, to find out whether that is sent. */
const SPENDING =
  '\ufeffDate,Description,Amount,Category\r\n' +
  '2026-01-02,Sample shop,"$1,234.50",groceries\r\n' +
  '2026-01-03,"Sample shop, ""second""\r\nfloor",20.25,Groceries\r\n' +
  '2026-01-04,Sample shop,-4.75,Groceries\r\n' +
  '2026-01-05,Sample shop,about 5,Gas\r\n' +
  '2026-01-06,Sample shop,30.10,E2E dining\r\n' +
  '2026-01-07,Sample shop,500,E2E transfers\r\n' +
  '2026-01-08,Sample shop,12.34,E2E pets\r\n';

const decision = (page: Page, name: string) => page.getByLabel(`${name} (`);

test('imports a CSV, and remembers the choices for the next Review', async ({ page }, testInfo) => {
  const file = testInfo.outputPath('spending.csv');
  writeFileSync(file, SPENDING);
  const sent: string[] = [];
  page.on('request', (request) => sent.push(request.url() + (request.postData() ?? '')));
  await openNew(page);
  await step(page, 'Buckets').click();
  await page.getByLabel('Actual for Merchandise').fill('7');

  const chooser = page.waitForEvent('filechooser');
  await page.getByLabel('Choose a CSV').focus();
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(file);
  await expect(page.getByRole('heading', { name: 'Import “spending.csv”' })).toBeFocused();
  await expect(page.getByText('Row 5: “about 5” is not a usable amount')).toBeVisible();
  await expect(button(page, 'Accept')).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(decision(page, 'E2E dining')).toBeFocused();
  await decision(page, 'E2E dining').selectOption('Restaurants');
  await decision(page, 'E2E transfers').selectOption('Ignore');
  await decision(page, 'E2E pets').selectOption('Add as new');
  await button(page, 'Accept').click();

  await expect(page.getByRole('heading', { name: 'Buckets', exact: true })).toBeFocused();
  await expect(page.getByLabel('Actual for Groceries')).toHaveValue('$1,250');
  await expect(saved(page)).toBeVisible();
  const actuals = async () =>
    (await stored(page)).buckets.map((bucket: { name: string; actual: string }) => [
      bucket.name,
      bucket.actual,
    ]);
  expect(await actuals()).toEqual([
    ['Groceries', '1250.00'],
    ['Gas', '0.00'],
    ['Restaurants', '30.10'],
    ['Merchandise', '0.00'],
    ['E2E pets', '12.34'],
  ]);
  const mappings = await (await page.request.get(MAPPINGS)).json();
  expect(mappings).toEqual([
    { csvName: 'e2e dining', bucket: 'Restaurants' },
    { csvName: 'e2e pets', bucket: 'E2E pets' },
    { csvName: 'e2e transfers', bucket: null },
  ]);
  await page.getByLabel('Actual for Gas').fill('5');
  await expect(saved(page)).toBeVisible();
  expect((await actuals())[1]).toEqual(['Gas', '5.00']);

  await button(page, 'New Review').click();
  await create(page, '2026-03', '2026-03');
  await step(page, 'Buckets').click();
  await page.getByLabel('Choose a CSV').setInputFiles(file);
  await expect(decision(page, 'E2E dining').locator('option:checked')).toHaveText('Restaurants');
  await expect(decision(page, 'E2E transfers').locator('option:checked')).toHaveText('Ignore');
  await expect(decision(page, 'E2E pets')).toHaveCount(0);
  await expect(button(page, 'Accept')).toBeEnabled();
  await button(page, 'Go back').click();
  await expect(page.getByLabel('Choose a CSV')).toBeFocused();
  await expect(page.getByLabel('Actual for Groceries')).toHaveValue('');

  expect(sent.filter((request) => request.includes('E2E pets')).length).toBeGreaterThan(0);
  expect(sent.filter((request) => /Sample shop|about 5/.test(request))).toEqual([]);
});

test('takes a dropped CSV, and stays on the page when one is dropped beside the Step', async ({
  page,
}) => {
  await openNew(page);
  await step(page, 'Buckets').click();
  const drop = async (selector: string) => {
    const dataTransfer = await page.evaluateHandle((text) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([text], 'dropped.csv', { type: 'text/csv' }));
      return transfer;
    }, SPENDING);
    const target = page.locator(selector);
    await target.dispatchEvent('dragover', { dataTransfer });
    return target.evaluate(
      (element, transfer) =>
        !element.dispatchEvent(
          new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }),
        ),
      dataTransfer,
    );
  };
  // Whether the page took it. If not, the browser opens the file.
  expect(await drop('h1')).toBe(true);
  await expect(page.getByRole('heading', { name: 'Buckets', exact: true })).toBeVisible();
  expect(await drop('app-buckets-table')).toBe(true);
  await expect(page.getByRole('heading', { name: 'Import “dropped.csv”' })).toBeFocused();
});

test('shows thousands of skipped rows on a phone, without a long wait', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openNew(page);
  await step(page, 'Buckets').click();
  const rows = Array.from({ length: 19_998 }, (_, i) => `${'x'.repeat(60)}${i},Gas`);
  const buffer = Buffer.from(['Amount,Bucket', '5,' + 'y'.repeat(150), ...rows].join('\n'));
  const files = { name: `${'z'.repeat(100)}.csv`, mimeType: 'text/csv', buffer };
  const start = Date.now();
  await page.getByLabel('Choose a CSV').setInputFiles(files);
  await expect(page.getByText('19998 rows are skipped')).toBeVisible();
  const took = Date.now() - start;
  expect(took).toBeLessThan(5000);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await button(page, 'Show more skipped rows (19798 left)').click();
  await expect(page.getByText('Row 203:')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

/** Exports from Summary, and reads the file as another program would. */
async function exportReview(page: Page) {
  const downloading = page.waitForEvent('download');
  await button(page, 'Export to Excel').click();
  const download = await downloading;
  const workbook = read(readFileSync(await download.path()), { cellNF: true, cellStyles: true });
  return {
    name: download.suggestedFilename(),
    workbook,
    values: (sheet: string): unknown[][] =>
      utils.sheet_to_json(workbook.Sheets[sheet], { header: 1, blankrows: true }),
  };
}

/** As on the device, which is the same machine here. */
function fileName() {
  const now = new Date();
  const [month, day] = [now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0'));
  return `${now.getFullYear()}-${month}-${day} Finances.xlsx`;
}

test('exports to Excel, after saving and backing up', async ({ page }) => {
  const libraries = watchLibraries(page);
  const sent: string[] = [];
  await openNew(page);
  await page.getByLabel('Checking').fill('1234.56');
  await page.getByLabel('Savings').fill('0.10');
  await step(page, 'Liabilities').click();
  await page.getByLabel('Loans').fill('-0.20');
  await step(page, 'Buckets').click();
  await page.getByLabel('Actual for Gas').fill('9999999999999.99');
  await button(page, 'Edit Buckets').click();
  await target(page, 'Gas').fill('50.05');
  await nameField(page, 'Merchandise').fill('=1+1');
  await button(page, 'Done').click();
  await step(page, 'Checklist').click();
  await page.getByLabel('Include bank statements').check();
  await step(page, 'Notes').click();
  const notes = page.getByRole('textbox', { name: 'Notes' });
  await notes.fill('Two\nlines ' + '😀'.repeat(20_000));
  await expect(saved(page)).toBeVisible();
  expect(await libraries()).toEqual([]);

  page.on('response', (response) => {
    const { origin } = new URL(response.url());
    if (origin !== new URL(REVIEWS).origin || response.request().method() === 'OPTIONS') return;
    sent.push(`${response.request().method()} ${new URL(response.url()).pathname}`);
  });
  // Not saved yet when the export starts, once that field is left.
  await step(page, 'Assets, done').click();
  await page.getByLabel('Investments').pressSequentially('7');
  await step(page, 'Summary').click();
  const { name, workbook, values } = await exportReview(page);
  await expect(page.getByText(`Downloaded “${fileName()}”.`, { exact: true })).toBeVisible();
  await expect(step(page, 'Summary, done')).toBeVisible();
  await expect(saved(page)).toBeVisible();
  expect(name).toBe(fileName());
  expect(await libraries()).toEqual(['xlsx', 'jszip']);
  expect(sent.map((request) => request.replace(/\d+$/, 'id'))).toEqual([
    'PUT /finance/reviews/id',
    'POST /backups',
    'PUT /finance/reviews/id',
  ]);
  expect((await stored(page)).steps[6].exported).toBe(true);

  expect(workbook.SheetNames).toEqual([
    'Net Worth',
    'Budget',
    'Checklist',
    'Notes',
    'Finance Review',
  ]);
  expect(workbook.Workbook!.Sheets!.map(({ Hidden }) => Hidden)).toEqual([0, 0, 0, 0, 1]);
  expect(values('Net Worth')).toEqual([
    ['Asset', 'Amount'],
    ['Checking', 1234.56],
    ['Savings', 0.1],
    ['Investments', 7],
    [],
    ['Liability', 'Amount'],
    ['Credit cards'],
    ['Loans', -0.2],
    [],
    ['Net Worth', 1241.86],
  ]);
  const netWorth = workbook.Sheets['Net Worth'];
  expect(netWorth['B10'].f).toBe('ROUND(SUM(B2:B5)-SUM(B7:B9),2)');
  expect(netWorth['B2'].z).toBe('"$"#,##0');
  expect(netWorth['B7']).toBeUndefined();
  expect(values('Budget').slice(2)).toEqual([
    ['Gas', 50.05, 100.1, 9999999999999.99, 'Over Target'],
    ['Restaurants'],
    ['=1+1'],
  ]);
  expect(workbook.Sheets['Budget']['A5'].f).toBeUndefined();
  expect(values('Checklist')).toEqual([
    ['Checklist'],
    ['Item', 'Done'],
    ['Include bank statements', 'Yes'],
    ['Include credit card purchases', 'No'],
  ]);
  const [, ...texts] = values('Notes');
  expect(texts.map(([title]) => title)).toEqual(['Notes', undefined]);
  expect(texts.map(([, text]) => text).join('')).toBe('Two\nlines ' + '😀'.repeat(20_000));
  expect(values('Finance Review').slice(0, 8)).toEqual([
    ['Format version', 1],
    ['Review name', 'Review 2026-01 to 2026-02'],
    ['Start month', '2026-01'],
    ['End month', '2026-02'],
    [],
    ['Order', 'Kind', 'Title'],
    [1, 'ASSETS', 'Assets'],
    [2, 'LIABILITIES', 'Liabilities'],
  ]);
});

test('exports to Excel also when saving and the backup fail, on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openNew(page);
  await page.route(`${REVIEWS}/*`, (route) => route.abort());
  await page.route(BACKUPS, (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/problem+json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ detail: 'Sample reason' }),
    }),
  );
  await page.getByLabel('Checking').fill('5');
  await step(page, 'Summary').click();
  const { values } = await exportReview(page);
  expect(values('Net Worth')[1]).toEqual(['Checking', 5]);
  const warning = page.getByRole('alert').first();
  await expect(warning).toContainText('Your last changes could not be saved.');
  await expect(warning).toContainText('The backup failed: Sample reason');
  await expect(warning).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 375, height: 740 },
]) {
  test(`shows how an export goes without moving the button, ${viewport.width} wide`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openNew(page);
    await step(page, 'Summary').click();
    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route(BACKUPS, async (route) => {
      await held;
      await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    });
    const place = async () => (await button(page, 'Export to Excel').boundingBox())!.y;
    const before = await place();
    const exporting = exportReview(page);
    await expect(page.getByText('Exporting…')).toBeInViewport({ ratio: 1 });
    expect(await place()).toBe(before);
    answer();
    await exporting;
    await expect(page.getByText(/^Downloaded/)).toBeInViewport({ ratio: 1 });
    expect(await place()).toBe(before);
    await expect(button(page, 'Export to Excel')).toBeFocused();
  });
}

test('imports an exported Review as a new one, also after changes in the file', async ({
  page,
}, testInfo) => {
  await openNew(page);
  await page.getByLabel('Checking').fill('1234.56');
  await page.getByLabel('Savings').fill('0.10');
  await step(page, 'Net Worth').click();
  await step(page, 'Buckets').click();
  await page.getByLabel('Actual for Gas').fill('9999999999999.99');
  await button(page, 'Edit Buckets').click();
  await target(page, 'Gas').fill('50.05');
  await nameField(page, 'Merchandise').fill('=1+1');
  await button(page, 'Done').click();
  await step(page, 'Checklist').click();
  await page.getByLabel('Include bank statements').check();
  await step(page, 'Notes').click();
  const notes = ' Two\nlines ' + '😀'.repeat(20_000) + ' ';
  await page.getByRole('textbox', { name: 'Notes' }).fill(notes);
  await step(page, 'Summary').click();
  const { workbook } = await exportReview(page);
  await expect(saved(page)).toBeVisible();
  const original = await stored(page);
  await page.request.delete(`${REVIEWS}/${original.id}`);
  // Or the server would answer that a script has not changed, without its code.
  await (await page.context().newCDPSession(page)).send('Network.clearBrowserCache');
  const libraries = watchLibraries(page);
  await page.reload();
  // Without any Review.
  await expect(button(page, 'Create Review')).toBeVisible();

  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(REVIEWS)) sent.push(request.method());
  });
  const save = (name: string) => {
    const path = testInfo.outputPath(name);
    writeFileSync(path, write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
    return path;
  };
  const chooser = page.waitForEvent('filechooser');
  await page.getByLabel('Choose an Excel file').focus();
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(save('same.xlsx'));
  await expect(page.getByRole('heading', { name: 'Import “same.xlsx”' })).toBeFocused();
  await expect(page.getByText('Two\nlines')).toBeVisible();
  expect(sent).toEqual([]);
  await button(page, 'Accept').click();
  await expect(page.getByRole('heading', { name: 'Assets', exact: true })).toBeFocused();
  await expect(saved(page)).toBeVisible();
  const imported = await stored(page);
  const unticked = structuredClone(original);
  unticked.steps[2].viewed = false;
  unticked.steps[6].exported = false;
  expect({ ...imported, id: 0 }).toEqual({ ...unticked, id: 0 });
  expect(await libraries()).toEqual([]);

  // A change that is not saved yet when the next file is accepted.
  await page.getByLabel('Investments').fill('7');
  const { 'Net Worth': netWorth, Budget: budget } = workbook.Sheets;
  netWorth['B3'] = { t: 'n', f: 'B2*2', v: 2469.12 };
  utils.sheet_add_aoa(budget, [['Pets', 20, undefined, 'abc']], { origin: 'A6' });
  await button(page, 'New Review').click();
  await page.getByLabel('Choose an Excel file').setInputFiles(save('wrong.xlsx'));
  await expect(page.getByText('“Budget” D6 should have an amount, but has “abc”.')).toBeVisible();
  await expect(button(page, 'Accept')).toHaveCount(0);
  await button(page, 'Go back').click();
  budget['D6'] = { t: 'n', v: 12.34 };
  await page.getByLabel('Choose an Excel file').setInputFiles(save('right.xlsx'));
  await button(page, 'Accept').click();
  await expect(page.getByText('Imported “right.xlsx” as a new Review.')).toBeVisible();
  await expect(page.getByLabel('Savings')).toHaveValue('$2,469');
  await expect(saved(page)).toBeVisible();
  await expect(picker(page).locator('option')).toHaveCount(2);
  const [newest, before] = await (await page.request.get(REVIEWS)).json();
  const get = async ({ id }: { id: number }) => (await page.request.get(`${REVIEWS}/${id}`)).json();
  expect((await get(newest)).assets[1]).toEqual({ name: 'Savings', amount: '2469.12' });
  expect((await get(newest)).buckets.at(-1)).toEqual({
    name: 'Pets',
    target: '20.00',
    actual: '12.34',
  });
  const changed = structuredClone(imported);
  changed.assets[2].amount = '7.00';
  expect(await get(before)).toEqual(changed);
});

test('shows an Excel file with long names on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openNew(page);
  await button(page, 'Edit Steps').click();
  await nameField(page, 'Checking').fill('x'.repeat(150));
  await nameField(page, 'Loans').fill('y'.repeat(150));
  await button(page, 'Done').click();
  await step(page, 'Summary').click();
  const { workbook } = await exportReview(page);
  await button(page, 'New Review').click();
  const choose = async () =>
    page.getByLabel('Choose an Excel file').setInputFiles({
      name: `${'z'.repeat(100)}.xlsx`,
      mimeType: '',
      buffer: write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer,
    });
  await choose();
  await expect(button(page, 'Accept')).toBeVisible();
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(375);
  await button(page, 'Go back').click();
  await expect(page.getByLabel('Choose an Excel file')).toBeFocused();
  workbook.Sheets['Net Worth']['B2'] = { t: 's', v: 'w'.repeat(150) };
  await choose();
  await expect(page.getByText('“Net Worth” B2 should have an amount')).toBeInViewport();
  expect(await width()).toBe(375);
});
