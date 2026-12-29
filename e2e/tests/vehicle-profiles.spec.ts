import { expect, Page, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const PROFILES = 'http://localhost:8081/vehicle/profiles';

// The test database is shared, so each test uses names of its own.
let name: string;
test.beforeEach(() => {
  name = `Sample sedan ${randomUUID()}`;
});

const picker = (page: Page) => page.getByLabel('Vehicle profile');
const pickedName = (page: Page) => picker(page).locator('option:checked');
const option = (page: Page, label: string) =>
  picker(page).getByRole('option', { name: label, exact: true });
const press = (page: Page, button: string) => page.getByRole('button', { name: button }).click();

/** Presses a button that asks for a name, and gives it. Returns the name it suggested. */
async function pressAndName(page: Page, button: string, answer: string) {
  let suggested = '';
  page.once('dialog', (dialog) => {
    suggested = dialog.defaultValue();
    return dialog.accept(answer);
  });
  await press(page, button);
  return suggested;
}

async function open(page: Page) {
  await page.goto('/vehicle');
  await expect(picker(page)).toBeVisible();
}

async function saveSample(page: Page) {
  await page.getByLabel('Name', { exact: true }).fill('Sample Owner');
  await page.getByLabel('Year').fill('2020');
  await page.getByLabel('Make').fill('Sample Make');
  await page.getByLabel('Model').fill('Sedan');
  await page.getByLabel('VIN').fill('SAMPLEVIN');
  const suggested = await pressAndName(page, 'Save as new', name);
  await expect(page.getByText(`Saved “${name}”.`)).toBeVisible();
  return suggested;
}

test('saves, picks, updates and deletes a Vehicle profile', async ({ page }) => {
  await open(page);
  expect(await saveSample(page)).toBe('2020 Sample Make Sedan');
  await expect(pickedName(page)).toHaveText(name);

  // Everything is saved, so reloading asks nothing. An unexpected dialog would be dismissed.
  await page.reload();
  await expect(pickedName(page)).toHaveText('None');
  await expect(page.getByLabel('Make')).toHaveValue('');

  await page.getByLabel('Odometer').fill('12345');
  await picker(page).selectOption(name);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Sample Owner');
  await expect(page.getByLabel('VIN')).toHaveValue('SAMPLEVIN');
  await expect(page.getByLabel('Odometer')).toHaveValue('12345');

  await page.getByLabel('VIN').fill('CHANGEDVIN');
  const renamed = `${name} renamed`;
  expect(await pressAndName(page, 'Update', renamed)).toBe(name);
  await expect(page.getByText(`Saved “${renamed}”.`)).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await press(page, 'Clear form');
  await expect(pickedName(page)).toHaveText('None');
  await expect(page.getByLabel('VIN')).toHaveValue('');

  await page.reload();
  await expect(option(page, name)).toHaveCount(0);
  await picker(page).selectOption(renamed);
  await expect(page.getByLabel('VIN')).toHaveValue('CHANGEDVIN');

  page.once('dialog', (dialog) => dialog.accept());
  await press(page, 'Delete');
  await expect(option(page, renamed)).toHaveCount(0);
  await expect(page.getByLabel('VIN')).toHaveValue('CHANGEDVIN');

  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await expect(picker(page)).toBeVisible();
  await expect(option(page, renamed)).toHaveCount(0);
});

test('keeps the entries when saving fails', async ({ page }) => {
  await open(page);
  await page.getByLabel('Make').fill('Sample Make');
  await page.route(PROFILES, (route) => route.abort());
  await pressAndName(page, 'Save as new', name);
  await expect(page.getByRole('alert')).toContainText(`Could not save “${name}”.`);
  await expect(page.getByLabel('Make')).toHaveValue('Sample Make');

  await page.unroute(PROFILES);
  await pressAndName(page, 'Save as new', name);
  await expect(page.getByText(`Saved “${name}”.`)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('keeps the entries when the profile was deleted in another tab', async ({ page, context }) => {
  await open(page);
  await saveSample(page);

  const other = await context.newPage();
  await open(other);
  await picker(other).selectOption(name);
  await expect(other.getByLabel('Make')).toHaveValue('Sample Make');
  other.once('dialog', (dialog) => dialog.accept());
  await press(other, 'Delete');
  await expect(option(other, name)).toHaveCount(0);

  await pressAndName(page, 'Update', name);
  await expect(page.getByRole('alert')).toContainText('no longer exists');
  await expect(pickedName(page)).toHaveText('None');
  await expect(picker(page)).toBeFocused();
  await expect(page.getByLabel('Make')).toHaveValue('Sample Make');
});

test('fits a phone, even with a long name', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await open(page);
  name = `${name} ${'x'.repeat(150)}`;
  await saveSample(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});
