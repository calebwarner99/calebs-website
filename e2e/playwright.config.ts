import { defineConfig, devices } from '@playwright/test';

const CI = !!process.env['CI'];

// Not the dev ports (8080, 4200), so the tests always start the current code and leave dev servers be.
// The UI's `e2e` configuration calls the backend on this port. `dev.cmd test` uses the same ones.
const BACKEND = 'http://localhost:8081';
const UI = 'http://localhost:4201';

export default defineConfig({
  testDir: './tests',
  // See playwright.production.config.ts.
  testIgnore: 'production/**',
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: UI,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // The database comes first: the backend does not start without it. Recreated, so that it is empty.
      command:
        'docker compose -p calebs-website-test -f ../docker-compose.test.yml up -d --wait ' +
        '--force-recreate && mvn -B -q install -DskipTests && mvn -B -pl app spring-boot:run',
      cwd: '../backend',
      // Real environment variables win over .env, which points at the personal database.
      env: {
        PORT: new URL(BACKEND).port,
        APP_LOCAL_MODE: 'true',
        APP_LOCAL_UI_ORIGIN: UI,
        SPRING_DATASOURCE_URL: 'jdbc:postgresql://localhost:5433/test',
        SPRING_DATASOURCE_USERNAME: 'test',
        SPRING_DATASOURCE_PASSWORD: 'test',
        // From backend/app, where Maven runs the backend.
        APP_BACKUP_COMMAND: 'node,../../scripts/backups/backup.mjs,test',
      },
      url: `${BACKEND}/actuator/health`,
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      command: `npx ng serve --configuration e2e --port ${new URL(UI).port}`,
      cwd: '../ui',
      url: UI,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
