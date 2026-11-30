import { readPort } from '@agents-review/shared/env';
import { defineConfig, devices } from '@playwright/test';

import { appServers, loadRepoEnv, requireLocalDatabase, webDir } from './playwright.servers';

// Same ports as `pnpm dev`.
loadRepoEnv();
requireLocalDatabase();

const webPort = readPort('WEB_PORT');
const apiPort = readPort('API_PORT');
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './e2e',
  globalTeardown: './e2e/global-teardown.ts',
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  // In CI, the HTML report (with traces) is uploaded as an artifact when e2e fails.
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${webPort}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Playwright starts the API and the web app itself, or reuses running ones locally.
  webServer: appServers({ appDir: webDir, apiPort, webPort, reuse: !isCI }),
});
