import { loadEnv } from '@agents-review/shared/env';
import { defineConfig, devices } from '@playwright/test';

import { e2eSchema } from './env';
import { appServers, loadRepoEnv, requireLocalDatabase, webDir } from './playwright.servers';

// Same ports as `pnpm dev`.
loadRepoEnv();
const env = loadEnv(e2eSchema);
requireLocalDatabase(env.DATABASE_URL);
const isCI = env.CI !== undefined;

export default defineConfig({
  testDir: './e2e',
  globalTeardown: './e2e/global-teardown.ts',
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  // In CI, the HTML report (with traces) is uploaded as an artifact when e2e fails.
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${env.WEB_PORT}`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Never reused: a server already on the port could be serving other code. Stop `pnpm dev` instead.
  webServer: appServers({
    appDir: webDir,
    apiPort: env.API_PORT,
    webPort: env.WEB_PORT,
    reuse: false,
  }),
});
