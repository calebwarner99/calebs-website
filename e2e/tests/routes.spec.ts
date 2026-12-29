import { expect, test } from '@playwright/test';

const HOME_HEADING = "Welcome to Caleb's Website";

const APPLETS = [
  { name: 'Finance Review', path: '/finance', shows: 'finance works!' },
  { name: 'Vehicle Report', path: '/vehicle', shows: 'Maintenance date' },
  { name: 'Punsite', path: '/punsite', shows: 'punsite works!' },
  // With one Workout its Start screen shows; with several, the list of them does.
  { name: 'Workout Timer', path: '/workout', shows: /^(Start Workout|Workouts)$/ },
];

test('shows Home', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await expect(page).toHaveTitle("Caleb's Website");
});

for (const { name, path, shows } of APPLETS) {
  test(`opens ${name} from the navbar`, async ({ page }) => {
    await page.goto('/');

    await page.getByRole('navigation').getByRole('link', { name }).click();

    await expect(page).toHaveURL(path);
    await expect(page).toHaveTitle(name);
    await expect(page.getByRole('main').getByText(shows).first()).toBeVisible();
  });

  test(`opens ${name} from a deep link`, async ({ page }) => {
    await page.goto(path);

    await expect(page).toHaveURL(path);
    await expect(page).toHaveTitle(name);
    await expect(page.getByRole('main').getByText(shows).first()).toBeVisible();
  });
}

test('sends an unknown route to Home', async ({ page }) => {
  await page.goto('/no-such-page');

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
});
