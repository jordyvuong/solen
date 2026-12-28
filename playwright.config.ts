import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'
import { APP_URL, E2E_DATABASE_URL, E2E_REDIS_URL, PORT, SMTP_URL } from './e2e/support/env'

const webDir = fileURLToPath(new URL('./apps/web/dist', import.meta.url))

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/support/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: APP_URL,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Production setup: the API serves the built interface (build apps/web first),
  // the worker delivers emails to Mailpit, which the tests read.
  webServer: [
    {
      command: 'pnpm --filter @repo/api start',
      // Not /api/health: the test database is created by globalSetup, after the servers start.
      url: APP_URL,
      reuseExistingServer: !process.env.CI,
      env: {
        API_PORT: String(PORT),
        APP_URL,
        WEB_DIR: webDir,
        DATABASE_URL: E2E_DATABASE_URL,
        REDIS_URL: E2E_REDIS_URL,
        BETTER_AUTH_SECRET: 'Zq8vN2kL5xR1tW7yB4mC9pF3hJ6sD0gA',
        // A whole story signs in more often than a person would.
        AUTH_RATE_LIMIT: 'false',
        // A test run never calls GitHub.
        UPDATE_CHECK: 'false',
        // ClamAV's signatures are too heavy for a test run; the API tests cover the scan.
        FILE_SCAN: 'off',
        STORAGE_DIR: fileURLToPath(new URL('./test-results/storage', import.meta.url)),
      },
    },
    {
      command: 'pnpm --filter @repo/worker start',
      wait: { stdout: /Worker ready \(queue: email\)/ },
      env: {
        DATABASE_URL: E2E_DATABASE_URL,
        REDIS_URL: E2E_REDIS_URL,
        SMTP_URL,
        MAIL_FROM: 'Solen <ne-pas-repondre@solen.local>',
        APP_URL,
        // As the API's: the worker moves files and reads the storage secrets.
        BETTER_AUTH_SECRET: 'Zq8vN2kL5xR1tW7yB4mC9pF3hJ6sD0gA',
        STORAGE_DIR: fileURLToPath(new URL('./test-results/storage', import.meta.url)),
      },
    },
  ],
})
