import { defineConfig, devices } from '@playwright/test'

/**
 * Browser tests against a running apps/web + apps/api pair (see the
 * `web-e2e` job in .github/workflows/apps-ci.yml for how CI starts them).
 * Locally: start both, then `npm run test:e2e`. E2E_BASE_URL overrides
 * the default http://localhost:3000.
 */
const baseURL = process.env.E2E_BASE_URL ?? 'http://localhost:3000'

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'only-on-failure',
    // Every test is a fresh browser, and each would install the offline
    // service worker, which fetches a handful of pages up front. A whole
    // run of them trips the app's per-IP page limit (proxy.ts), which
    // real visitors, installing it once, never come near.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], storageState: 'e2e/.auth/user.json' },
      dependencies: ['setup'],
      testIgnore: /\.phone\.spec\.ts/,
    },
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], storageState: 'e2e/.auth/user.json' },
      dependencies: ['setup'],
      testMatch: /\.phone\.spec\.ts/,
    },
  ],
})
