import { expect, Page, test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const BUILD = '../ui/dist/ui/browser';
const SITE = 'http://site.invalid';

/** Each applet that can save private data, with the control for it, which must not show. */
const APPLETS = [
  {
    name: 'Vehicle Report',
    path: '/vehicle',
    shows: 'Maintenance date',
    hides: 'Vehicle profile',
    // Requests to the backend that are fine on the public Site.
    mayRequest: [] as string[],
  },
];

/** Serves the build as Cloudflare does, and stands in for the backend. Lists what it is asked for. */
async function serve(page: Page) {
  const requested: string[] = [];
  await page.route('**/*', (route) => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== SITE) {
      requested.push(pathname);
      // An empty list, so that a control that should not be there would show.
      return route.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } });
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
    expect(requested).toContain('/actuator/health');
    const others = requested.filter((path) => path !== '/actuator/health');
    expect(others.filter((path) => !mayRequest.includes(path))).toEqual([]);
  });
}
