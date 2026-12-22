import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  // Maps server-only to an empty module, so the e2e helpers can use the server's own db code.
  tsconfig: './tests/e2e/tsconfig.e2e.json',
  // A test can wait up to 60 s for one photo to upload, and some wait twice (two languages, or a
  // failed upload and its retry), plus up to 30 s for the email step. Playwright's default 30 s
  // would end those tests before their own waits did.
  timeout: 180_000,
  use: { baseURL: 'http://localhost:3100' },
  webServer: {
    command: 'npm run build && npm run start -- -p 3100',
    url: 'http://localhost:3100',
    reuseExistingServer: false,
    timeout: 240_000,
  },
  projects: [
    // The quote and business tests make real requests in the production project, so they run once, on the phone.
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } }, testIgnore: /(quote|business)\.spec\.ts/ },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
})
