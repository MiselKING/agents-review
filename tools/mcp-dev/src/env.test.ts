import { loadEnv } from '@agents-review/shared/env';
import { expect, it } from 'vitest';

import { envSchema } from './env.ts';

it('reads the database URL and the GitHub token', () => {
  const env = { DATABASE_URL: 'postgres://u:p@localhost/db', GITHUB_MCP_TOKEN: 'token' };
  expect(loadEnv(envSchema, env)).toEqual(env);
});

it('stops on an invalid database URL', () => {
  expect(() => loadEnv(envSchema, { DATABASE_URL: 'localhost:5432/db' })).toThrow(
    '✖ DATABASE_URL: must look like',
  );
});

it('starts without either, so each tool can report what it lacks', () => {
  expect(loadEnv(envSchema, {})).toEqual({});
  expect(loadEnv(envSchema, { DATABASE_URL: '', GITHUB_MCP_TOKEN: '' })).toEqual({});
});
