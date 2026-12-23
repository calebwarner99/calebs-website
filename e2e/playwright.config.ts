import { defineConfig, devices } from '@playwright/test';

const CI = !!process.env['CI'];

export default defineConfig({
  testDir: './tests',
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Already running servers are reused, except in CI.
  webServer: [
    {
      // The database comes first: the backend does not start without it.
      command:
        'docker compose up -d --wait && mvn -B -q install -DskipTests && mvn -B -pl app spring-boot:run',
      cwd: '../backend',
      url: 'http://localhost:8080/actuator/health',
      reuseExistingServer: !CI,
      timeout: 300_000,
    },
    {
      command: 'npm start',
      cwd: '../ui',
      url: 'http://localhost:4200',
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
  ],
});
