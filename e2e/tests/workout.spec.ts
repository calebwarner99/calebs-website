import { expect, Page, test } from '@playwright/test';

const START = new Date('2026-01-01T12:00:00Z').getTime();

/** Lets the given time pass on the stopped clock, then gives the page a moment to redraw. */
async function pass(page: Page, seconds: number) {
  await page.clock.fastForward(seconds * 1000);
  await page.clock.runFor(100);
}

async function press(page: Page, key: string) {
  await page.keyboard.press(key);
  await page.clock.runFor(100);
}

async function click(page: Page, name: string) {
  await page.getByRole('button', { name }).click();
  await page.clock.runFor(100);
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: START });
  await page.goto('/workout');

  // Other tests may have saved Workouts of their own by now, and then the list comes first.
  const start = page.getByRole('button', { name: 'Start Workout' });
  const abs = page.getByRole('button', { name: 'Start Abs', exact: true });
  await expect(start.or(abs)).toBeVisible();
  if (await abs.isVisible()) await abs.click();
  await expect(start).toBeVisible();

  // From here on time passes only when a test says so.
  await page.clock.pauseAt(START + 60_000);
  await click(page, 'Start Workout');
});

test('runs the Abs Workout to "Workout Complete"', async ({ page }) => {
  const current = page.locator('.current');
  await expect(current).toHaveText('Crunch');

  await pass(page, 30);
  await expect(current).toHaveText('Crunch w/ Knee Lift');

  // The twenty Exercises last ten minutes.
  await pass(page, 570);
  await expect(page.getByText('Workout Complete')).toBeVisible();
});

test('pauses and resumes', async ({ page }) => {
  const timeLeft = page.locator('.time-left');
  await pass(page, 10);
  await expect(timeLeft).toHaveText('20s');

  await press(page, 'Space');
  await pass(page, 60);
  await expect(page.getByText('Paused')).toBeVisible();
  await expect(timeLeft).toHaveText('20s');

  await press(page, 'Space');
  await pass(page, 5);
  await expect(timeLeft).toHaveText('15s');
});

test('skips forward and rewinds', async ({ page }) => {
  const current = page.locator('.current');
  const timeLeft = page.locator('.time-left');

  for (let skip = 0; skip < 6; skip++) await click(page, '+5s');
  await expect(current).toHaveText('Crunch w/ Knee Lift');

  await click(page, '−5s');
  await expect(current).toHaveText('Crunch');
  await expect(timeLeft).toHaveText('5s');
});

test('resets to the Start screen', async ({ page }) => {
  await pass(page, 45);

  await click(page, 'Reset');

  await expect(page.getByRole('button', { name: 'Start Workout' })).toBeVisible();
  await expect(page.locator('.current')).toHaveText('Crunch');
  await expect(page.locator('.time-left')).toHaveText('30s');
});
