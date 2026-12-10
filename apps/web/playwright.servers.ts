import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { findNonLocalDatabase } from '@agents-review/db';
import type * as z from 'zod';

import type { portsSchema } from './env';

export const webDir = fileURLToPath(new URL('.', import.meta.url));

/** Loads the repo-root .env, as `pnpm dev` does. Real env vars win. */
export function loadRepoEnv() {
  const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

/** Stops the run unless DATABASE_URL is local: the tests and screenshots write to it. */
export function requireLocalDatabase(databaseUrl: string) {
  const problem = findNonLocalDatabase(databaseUrl);
  if (problem) throw new Error(problem);
}

/** Playwright `webServer` entries for the API and the web app of the apps/web folder `appDir`. */
export function appServers({
  appDir,
  apiPort,
  webPort,
  reuse,
  name = '',
}: {
  appDir: string;
  apiPort: number;
  webPort: number;
  reuse: boolean;
  name?: string;
}) {
  // Keys typed by the schema, so renaming a variable there fails typecheck here.
  const env: Record<keyof z.output<typeof portsSchema>, string> = {
    API_PORT: String(apiPort),
    WEB_PORT: String(webPort),
  };
  return [
    {
      name: `${name}API`,
      command: 'pnpm --filter @agents-review/api start',
      cwd: appDir,
      env,
      url: `http://localhost:${apiPort}/graphql`,
      reuseExistingServer: reuse,
    },
    {
      name: `${name}Web`,
      // Vite refuses a second dev server per folder, which stops `pnpm screenshot` during `pnpm dev`.
      command: 'pnpm dev --bypass-lock',
      cwd: appDir,
      env,
      url: `http://localhost:${webPort}`,
      reuseExistingServer: reuse,
    },
  ];
}
