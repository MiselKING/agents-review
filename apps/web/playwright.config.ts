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
  // Never reused: a server already on the port could be serving other code. Stop `pnpm dev` instead.
  webServer: appServers({ appDir: webDir, apiPort, webPort, reuse: false }),
});
