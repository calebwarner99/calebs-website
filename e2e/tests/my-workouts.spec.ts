import { expect, Page, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const BACKEND = 'http://localhost:8081';
const WORKOUTS = `${BACKEND}/workout/workouts`;
const MY_WORKOUTS = `${BACKEND}/workout/my-workouts`;

// The test database is shared, so each test uses names of its own.
let name: string;
test.beforeEach(() => {
  name = `Legs ${randomUUID()}`;
});

const button = (page: Page, label: string) =>
  page.getByRole('main').getByRole('button', { name: label, exact: true });
const group = (page: Page, title: string) => page.getByRole('region', { name: title });
/** The Workout with exactly this name in the list. */
const listed = (page: Page, label: string) =>
  page.getByRole('main').getByRole('group', { name: label, exact: true });
const exercise = (page: Page, number: number) =>
  page.getByRole('group', { name: `Exercise ${number}`, exact: true });

/** Opens the list, which comes second as long as there is only one Workout. */
async function openList(page: Page) {
  await page.goto('/workout');
  const newWorkout = button(page, 'New Workout');
  const all = button(page, 'All Workouts');
  await expect(newWorkout.or(all)).toBeVisible();
  if (await all.isVisible()) await all.click();
  await expect(newWorkout).toBeVisible();
}

async function fillInExercise(page: Page, number: number, title: string, seconds: string) {
  await exercise(page, number).getByLabel('Exercise name').fill(title);
  await exercise(page, number).getByLabel('Duration (seconds)').fill(seconds);
}

async function saveSample(page: Page) {
  await button(page, 'New Workout').click();
  await page.getByLabel('Workout name').fill(name);
  await fillInExercise(page, 1, 'Squat', '30');
  await button(page, 'Add Exercise').click();
  await fillInExercise(page, 2, 'Rest', '10');
  await button(page, 'Save').click();
  await expect(listed(page, name)).toBeVisible();
}

test('creates, runs, edits, copies and deletes a Workout', async ({ page }) => {
  await openList(page);
  await saveSample(page);
  await expect(group(page, 'My Workouts').getByText(name)).toBeVisible();
  await expect(listed(page, name)).toContainText('40 s');
  await expect(button(page, `Edit ${name}`)).toBeFocused();

  // Everything is saved, so reloading asks nothing. An unexpected dialog would be dismissed.
  await openList(page);
  await button(page, `Edit ${name}`).click();
  await expect(page.getByLabel('Workout name')).toHaveValue(name);
  // By keyboard: the focus moves along with the Exercise.
  await exercise(page, 1).getByRole('button', { name: 'Move down' }).press('Enter');
  await expect(exercise(page, 2).getByLabel('Exercise name')).toHaveValue('Squat');
  await expect(exercise(page, 2).getByRole('button', { name: 'Move down' })).toBeFocused();
  await exercise(page, 2).getByRole('button', { name: 'Duplicate' }).press('Enter');
  await expect(exercise(page, 3).getByRole('button', { name: 'Duplicate' })).toBeFocused();
  await exercise(page, 3).getByLabel('Duration (seconds)').fill('45');
  await expect(page.getByText('Total time: 1 min 25 s')).toBeVisible();
  await button(page, 'Save').click();
  await expect(listed(page, name)).toContainText('1 min 25 s');

  await button(page, `Start ${name}`).click();
  await expect(page.locator('.current')).toHaveText('Rest');
  await expect(page.locator('.next')).toHaveText('Next: Squat');
  await button(page, 'All Workouts').click();

  const copy = `${name} (copy)`;
  await button(page, `Copy ${name}`).click();
  await expect(page.getByLabel('Workout name')).toHaveValue(copy);
  await button(page, 'Cancel').click();
  await openList(page);
  await expect(listed(page, copy)).toHaveCount(0);
  await button(page, `Copy ${name}`).click();
  await button(page, 'Save').click();
  await expect(listed(page, copy)).toContainText('1 min 25 s');

  for (const label of [name, copy]) {
    page.once('dialog', (dialog) => dialog.accept());
    await button(page, `Delete ${label}`).click();
    await expect(listed(page, label)).toHaveCount(0);
  }
  await openList(page);
  await expect(listed(page, 'Abs')).toBeVisible();
  await expect(listed(page, name)).toHaveCount(0);
});

test('offers Start and Copy for a built-in Workout', async ({ page }) => {
  await openList(page);
  const abs = group(page, 'Built-in').getByRole('group', { name: 'Abs', exact: true });
  await expect(abs).toContainText('10 min');
  await expect(abs.getByRole('button')).toHaveText(['Start', 'Copy']);
});

test('goes straight to the only Workout, with a way back to the list', async ({ page }) => {
  // Other tests may be saving Workouts right now.
  await page.route(WORKOUTS, async (route) => {
    const response = await route.fetch();
    const all: { name: string; builtIn: boolean }[] = await response.json();
    await route.fulfill({ response, json: all.filter(({ builtIn }) => builtIn) });
  });
  await page.goto('/workout');
  await expect(button(page, 'Start Workout')).toBeVisible();
  await button(page, 'All Workouts').click();
  await expect(button(page, 'Start Abs')).toBeFocused();
  await button(page, 'Start Abs').click();
  await expect(button(page, 'Start Workout')).toBeVisible();
});

test('keeps the entries when saving fails, and retries', async ({ page }) => {
  await openList(page);
  await button(page, 'New Workout').click();
  await page.getByLabel('Workout name').fill(name);
  await fillInExercise(page, 1, 'Squat', '30');
  await page.route(MY_WORKOUTS, (route) => route.abort());
  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toContainText(`Could not save “${name}”.`);
  await expect(page.getByLabel('Workout name')).toHaveValue(name);

  await page.unroute(MY_WORKOUTS);
  await button(page, 'Retry').click();
  await expect(listed(page, name)).toContainText('30 s');
});

test('saves as new a Workout that was deleted in another tab', async ({ page, context }) => {
  await openList(page);
  await saveSample(page);
  await button(page, `Edit ${name}`).click();
  await expect(page.getByLabel('Workout name')).toHaveValue(name);

  const other = await context.newPage();
  await openList(other);
  other.once('dialog', (dialog) => dialog.accept());
  await button(other, `Delete ${name}`).click();
  await expect(listed(other, name)).toHaveCount(0);

  await button(page, 'Save').click();
  await expect(page.getByRole('alert')).toContainText('no longer exists');
  await button(page, 'Save as new').click();
  await expect(listed(page, name)).toContainText('40 s');
});

test('warns before unsaved changes are lost', async ({ page }) => {
  await openList(page);
  await button(page, 'New Workout').click();
  await page.getByLabel('Workout name').fill(name);

  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    return dialog.dismiss();
  });
  await button(page, 'Cancel').click();
  await page.getByRole('navigation').getByRole('link', { name: 'Punsite' }).click();
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toEqual(['confirm', 'confirm', 'beforeunload']);
  await expect(page.getByLabel('Workout name')).toHaveValue(name);
});

test('takes a long Workout typed without a pause', async ({ page }) => {
  await openList(page);
  await button(page, 'New Workout').click();
  await expect(page.getByLabel('Workout name')).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press('Tab');
  for (let number = 1; number <= 40; number++) {
    if (number > 1) await button(page, 'Add Exercise').click();
    await page.keyboard.type(`Exercise ${number}`);
    await page.keyboard.press('Tab');
    await page.keyboard.type('30');
  }
  await button(page, 'Save').click();
  await expect(listed(page, name)).toContainText('20 min');
});

test('keeps the focus on Save when it is clicked again while saving', async ({ page }) => {
  await openList(page);
  await button(page, 'New Workout').click();
  await page.getByLabel('Workout name').fill(name);
  await fillInExercise(page, 1, 'Squat', '30');
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  let saves = 0;
  await page.route(MY_WORKOUTS, async (route) => {
    saves++;
    await held;
    await route.continue();
  });
  const save = button(page, 'Save');
  await save.click();
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  const { x, y } = (await save.boundingBox())!;
  await page.mouse.click(x + 5, y + 5);
  await expect(save).toBeFocused();
  answer();
  await expect(listed(page, name)).toBeVisible();
  expect(saves).toBe(1);
});

test('brings a failed save into view on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await openList(page);
  await button(page, 'New Workout').click();
  await page.getByLabel('Workout name').fill(name);
  await fillInExercise(page, 1, 'Squat', '30');
  await page.route(MY_WORKOUTS, (route) => route.abort());
  await button(page, 'Save').click();
  await expect(button(page, 'Retry')).toBeInViewport({ ratio: 1 });
});

for (const size of [
  { width: 1280, height: 720 },
  { width: 375, height: 740 },
]) {
  test(`shows a failed delete in view, ${size.width} px wide`, async ({ page }) => {
    await page.setViewportSize(size);
    const workouts = Array.from({ length: 12 }, (_, i) => ({
      id: 1000 + i,
      name: `Sample ${String(i + 1).padStart(2, '0')}`,
      totalSeconds: 60,
      builtIn: false,
    }));
    await page.route(WORKOUTS, (route) => route.fulfill({ json: workouts }));
    await page.route(`${MY_WORKOUTS}/*`, (route) => route.abort());
    await page.goto('/workout');
    page.once('dialog', (dialog) => dialog.accept());
    await button(page, 'Delete Sample 12').click();
    const alert = listed(page, 'Sample 12').getByRole('alert');
    await expect(alert).toContainText('Could not delete “Sample 12”.');
    await expect(alert).toBeInViewport({ ratio: 1 });
  });
}

test('fits a phone, even with long names', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openList(page);
  name = `${name} ${'x'.repeat(150)}`;
  await saveSample(page);
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(375);
  // The buttons are beside each other.
  const tops = await listed(page, name)
    .getByRole('button')
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  await button(page, `Edit ${name}`).click();
  await expect(page.getByLabel('Workout name')).toHaveValue(name);
  expect(await width()).toBe(375);
});
