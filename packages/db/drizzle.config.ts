import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadEnv } from '@agents-review/shared/env';
import { defineConfig } from 'drizzle-kit';

import { dbSchema } from './src/env.ts';

// drizzle-kit runs from packages/db; load the repo-root .env (it doesn't override real env vars).
const envFile = resolve(process.cwd(), '../../.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const url = loadEnv(dbSchema).DATABASE_URL;

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
  dbCredentials: { url },
  strict: true,
  verbose: true,
});
