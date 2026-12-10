import { join } from 'node:path';

import { dbSchema } from '@agents-review/db/env';
import { loadEnv } from '@agents-review/shared/env';
import { defineConfig } from '@playwright/test';

import { appServers, loadRepoEnv, requireLocalDatabase } from './playwright.servers';
import { CAPTURE_CONTEXT } from './screenshot/capture';
import { type Servers, settingsFromEnv } from './screenshot/options';

// Run by `pnpm screenshot` (screenshot/cli.ts), which sets the SCREENSHOT_* variables.
loadRepoEnv();
requireLocalDatabase(loadEnv(dbSchema).DATABASE_URL);

const settings = settingsFromEnv(process.env);

// Never reused: a server already on the port could be serving other code.
const servers = (side: Servers, name: string) =>
  appServers({
    appDir: join(side.dir, 'apps', 'web'),
    apiPort: side.apiPort,
    webPort: side.webPort,
    reuse: false,
    name,
  });

export default defineConfig({
  testDir: './screenshot',
  testMatch: 'capture.spec.ts',
  outputDir: './test-results/screenshot',
  globalSetup: './screenshot/global-setup.ts',
  forbidOnly: true,
  retries: 0,
  timeout: 60_000,
  reporter: 'list',
  use: CAPTURE_CONTEXT,
  // One project per side, each against its own servers.
  projects: settings.sides.map((side) => {
    const target = side === 'before' ? settings.before : settings.after;
    if (!target) throw new Error(`No servers for the ${side} side.`);
    return { name: side, use: { baseURL: `http://localhost:${target.webPort}` } };
  }),
  webServer: [
    ...(settings.before ? servers(settings.before, 'Before ') : []),
    ...(settings.after ? servers(settings.after, '') : []),
  ],
});
