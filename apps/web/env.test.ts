// @vitest-environment node
import { loadEnv } from '@agents-review/shared/env';
import { expect, it } from 'vitest';

import { e2eSchema, portsSchema } from './env.ts';

const ports = { API_PORT: '4000', WEB_PORT: '5173' };

it('reads both ports without a database', () => {
  expect(loadEnv(portsSchema, ports)).toEqual({ API_PORT: 4000, WEB_PORT: 5173 });
});

it.each([
  [undefined, undefined],
  ['', undefined],
  ['true', 'true'],
  ['woodpecker', 'woodpecker'],
])('reads CI=%j as %j', (value, expected) => {
  const env = { ...ports, DATABASE_URL: 'postgres://u:p@localhost/db', CI: value };
  expect(loadEnv(e2eSchema, env).CI).toBe(expected);
});
