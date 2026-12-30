import { defineConfig, devices } from '@playwright/test';

/** Tests of the UI as it is deployed. They answer every request themselves, so they start no server. */
export default defineConfig({
  testDir: './tests/production',
  outputDir: './test-results/production',
  globalSetup: './tests/production/build.ts',
  forbidOnly: !!process.env['CI'],
  reporter: 'list',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
