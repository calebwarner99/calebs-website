import { expect, test } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Where scripts/backups/targets.mjs puts backups of the test database.
const FOLDER = join(tmpdir(), 'calebs-website-test', 'backups');
const backups = () =>
  existsSync(FOLDER) ? readdirSync(FOLDER).filter((name) => name.endsWith('.dump.asc')) : [];

test('the backend backs up its database', async ({ request }) => {
  const before = backups();

  const response = await request.post('http://localhost:8081/backups');

  expect(response.status(), await response.text()).toBe(204);
  expect(backups()).not.toHaveLength(before.length);
});
