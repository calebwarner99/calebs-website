import { expect, Page, test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { read, utils } from 'xlsx';
import { watchLibraries } from '../libraries.js';

const BUILD = '../ui/dist/ui/browser';
const SITE = 'http://site.invalid';
const HEALTH = 'GET /actuator/health';

/** Each applet that can save private data, with the control for it, which must not show. */
const APPLETS = [
  {
    name: 'Finance Review',
    path: '/finance',
    shows: 'Start month',
    hides: 'Saved',
    mayRequest: [] as string[],
  },
  {
    name: 'Vehicle Report',
    path: '/vehicle',
    shows: 'Maintenance date',
    hides: 'Vehicle profile',
    // Requests to the backend that are fine on the public Site.
    mayRequest: [] as string[],
  },
  {
    name: 'Workout Timer',
    path: '/workout',
    shows: 'Built-in',
    hides: 'New Workout',
    mayRequest: ['GET /workout/workouts'],
  },
];

const ABS = { id: 1, name: 'Abs', totalSeconds: 600, builtIn: true };
const LEGS = { id: 2, name: 'Legs', totalSeconds: 115, builtIn: true };

/** What the backend answers. Anything else is an empty list, so that a control that should not be there would show. */
const ANSWERS: Record<string, unknown> = {
  // The backend sends no user's own Workout with local mode off. One is here to show that it would not show.
  '/workout/workouts': [ABS, LEGS, { ...LEGS, id: 3, name: 'Private', builtIn: false }],
  '/workout/workouts/1': { ...ABS, exercises: [{ name: 'Plank', durationSeconds: 30 }] },
};

/** Serves the build as Cloudflare does, and stands in for the backend. Lists what it is asked for. */
async function serve(page: Page, answers = ANSWERS) {
  const requested: string[] = [];
  await page.route('**/*', (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== SITE) {
      requested.push(`${route.request().method()} ${pathname}`);
      return route.fulfill({
        json: answers[pathname] ?? [],
        headers: { 'access-control-allow-origin': '*' },
      });
    }
    const file = join(BUILD, pathname);
    const found = pathname !== '/' && existsSync(file);
    return route.fulfill({ path: found ? file : join(BUILD, 'index.html') });
  });
  return requested;
}

for (const { name, path, shows, hides, mayRequest } of APPLETS) {
  test(`${name} offers no saving and asks the backend for no private data`, async ({ page }) => {
    const requested = await serve(page);
    await page.goto(SITE + path);
    await expect(page.getByText(shows, { exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');

    await expect(page.getByText(hides, { exact: true })).toHaveCount(0);
    // The Site always requests its health, so finding that shows that requests are seen here.
    expect(requested).toContain(HEALTH);
    const others = requested.filter((request) => request !== HEALTH);
    expect(others.filter((request) => !mayRequest.includes(request))).toEqual([]);
  });
}

test('Finance Review sends nothing that is entered, and says so', async ({ page }) => {
  const requested = await serve(page);
  const libraries = watchLibraries(page);
  await page.goto(SITE + '/finance');
  await expect(page.getByText('Nothing you enter here is saved or sent anywhere.')).toBeVisible();
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Create Review').click();
  await page.getByLabel('Savings').fill('1234.56');
  await button('Net Worth').click();
  await expect(page.getByText('$1,235')).toHaveCount(2);
  await button('Buckets').click();
  const spending = Buffer.from('Amount,Category\n12.34,Gas\n5,Sample transfers');
  const chooseCsv = () =>
    page
      .getByLabel('Choose a CSV')
      .setInputFiles({ name: 'spending.csv', mimeType: 'text/csv', buffer: spending });
  await chooseCsv();
  const decision = page.getByLabel('Sample transfers (');
  await decision.selectOption('Ignore');
  await button('Accept').click();
  await expect(page.getByLabel('Actual for Gas')).toHaveValue('$12');
  await chooseCsv();
  await expect(decision.locator('option:checked')).toHaveText('Ignore');
  await button('Go back').click();
  await button('Notes').click();
  await page.getByRole('textbox', { name: 'Notes' }).fill('Sample note');
  await button('Edit Steps').click();
  await page.getByLabel('Asset name').first().fill('Everyday');
  await button('Done').click();
  await button('Summary').click();
  expect(await libraries()).toEqual([]);
  const downloading = page.waitForEvent('download');
  await button('Export to Excel').click();
  const exported = await (await downloading).path();
  const { Sheets } = read(readFileSync(exported));
  expect(utils.sheet_to_json(Sheets['Net Worth'], { header: 1 })).toContainEqual([
    'Savings',
    1234.56,
  ]);
  await expect(button('Summary, done')).toBeVisible();
  expect(await libraries()).toEqual(['xlsx', 'jszip']);
  await button('New Review').click();
  await page.getByLabel('Review name').fill('Another');
  await button('Create Review').click();
  await page.getByLabel('Review', { exact: true }).selectOption({ index: 1 });
  await expect(button('Notes, done')).toBeVisible();
  await button('New Review').click();
  await page.getByLabel('Choose an Excel file').setInputFiles(exported);
  await expect(page.getByText('Sample note')).toBeVisible();
  await button('Accept').click();
  await page.getByLabel('Savings').focus();
  await expect(page.getByLabel('Savings')).toHaveValue('1234.56');
  await expect(page.getByLabel('Review', { exact: true }).locator('option')).toHaveCount(3);

  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    return dialog.dismiss();
  });
  await page.getByRole('navigation').getByRole('link', { name: 'Punsite' }).click();
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toEqual(['confirm', 'beforeunload']);
  await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
  expect(requested).toEqual([HEALTH]);
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 375, height: 740 },
]) {
  test(`Finance Review shows how an import goes in view, ${viewport.width} wide`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await serve(page);
    await page.goto(SITE + '/finance');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    await button('Create Review').click();
    await button('Notes').click();
    await page.getByRole('textbox', { name: 'Notes' }).fill('Sample line\n'.repeat(300));
    await button('Summary').click();
    const downloading = page.waitForEvent('download');
    await button('Export to Excel').click();
    const exported = await (await downloading).path();

    /** The reason for refusing a file, which nothing may cover. */
    const expectRefusal = async (label: string) => {
      const wrong = { name: 'wrong.pdf', mimeType: '', buffer: Buffer.from('\0') };
      await page.getByLabel(label).setInputFiles(wrong);
      const alert = page.getByText('Could not import “wrong.pdf”.');
      await expect(alert).toBeInViewport({ ratio: 1 });
      const { y, height } = (await alert.boundingBox())!;
      const bar = (await page.locator('.save-status').boundingBox())!;
      expect(y + height).toBeLessThanOrEqual(bar.y);
    };
    await button('Buckets').click();
    await expectRefusal('Choose a CSV');
    await button('New Review').click();
    await expectRefusal('Choose an Excel file');

    await page.getByLabel('Choose an Excel file').setInputFiles({
      name: 'right.xlsx',
      mimeType: '',
      buffer: readFileSync(exported),
    });
    await expect(button('Accept')).toBeInViewport({ ratio: 1 });
    await page.getByRole('heading', { name: 'Summary', exact: true }).scrollIntoViewIfNeeded();
    await expect(button('Go back')).toBeInViewport({ ratio: 1 });
    await button('Accept').click();
    await expect(page.getByText('Imported “right.xlsx” as a new Review.')).toBeInViewport({
      ratio: 1,
    });
    await expect(page.getByRole('heading', { name: 'Assets', exact: true })).toBeInViewport();
  });
}

test('Workout Timer shows only built-in Workouts and Start, and runs one', async ({ page }) => {
  const requested = await serve(page);
  await page.goto(SITE + '/workout');
  const main = page.getByRole('main');
  await expect(main.getByRole('button')).toHaveText(['Start', 'Start']);
  await expect(main.getByText('10 min')).toBeVisible();
  await expect(main.getByText('Private')).toHaveCount(0);
  await expect(main.getByText('My Workouts')).toHaveCount(0);

  await main.getByRole('button', { name: 'Start Abs' }).click();
  await main.getByRole('button', { name: 'Start Workout' }).click();
  await expect(main.locator('.current')).toHaveText('Plank');
  await page.waitForLoadState('networkidle');
  expect(requested.filter((request) => request !== HEALTH)).toEqual([
    'GET /workout/workouts',
    'GET /workout/workouts/1',
  ]);
});

test('Workout Timer works with a backend that is not redeployed yet', async ({ page }) => {
  await serve(page, { ...ANSWERS, '/workout/workouts': [{ id: 1, name: 'Abs' }] });
  await page.goto(SITE + '/workout');
  await expect(page.getByRole('button', { name: 'Start Workout' })).toBeVisible();
  await page.getByRole('button', { name: 'All Workouts' }).click();
  await expect(page.getByRole('main').getByRole('button')).toHaveText(['Start']);
});
