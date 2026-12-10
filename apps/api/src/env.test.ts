import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { loadEnv } from '@agents-review/shared/env';
import { expect, it } from 'vitest';

import { envSchema } from './env.ts';

const valid = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/db',
  API_PORT: '4000',
  API_GRAPHIQL: 'true',
};

it('reads only what the API needs', () => {
  expect(loadEnv(envSchema, { ...valid, WEB_PORT: '5173' })).toEqual({
    DATABASE_URL: valid.DATABASE_URL,
    API_PORT: 4000,
    API_GRAPHIQL: true,
  });
});

it('turns GraphiQL off', () => {
  expect(loadEnv(envSchema, { ...valid, API_GRAPHIQL: 'false' }).API_GRAPHIQL).toBe(false);
});

it('explains a GraphiQL setting that is neither on nor off', () => {
  expect(() => loadEnv(envSchema, { ...valid, API_GRAPHIQL: 'maybe' })).toThrow(
    '✖ API_GRAPHIQL: must be true or false\n',
  );
});

it('stops the API at startup, naming every missing variable', async () => {
  const index = fileURLToPath(new URL('index.ts', import.meta.url));
  const env = { PATH: process.env.PATH ?? '' };
  const failure: unknown = await promisify(execFile)(process.execPath, [index], { env }).then(
    () => new Error('The API started.'),
    (error: unknown) => error,
  );
  if (!(failure instanceof Error)) throw new Error('Expected the process to fail.');
  expect(failure).toMatchObject({ code: 1 });
  for (const name of Object.keys(valid)) {
    expect(Reflect.get(failure, 'stderr')).toContain(`✖ ${name}: missing`);
  }
});
