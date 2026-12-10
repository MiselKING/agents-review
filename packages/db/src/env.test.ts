import { loadEnv } from '@agents-review/shared/env';
import { describe, expect, it } from 'vitest';

import { dbSchema, migrateSchema } from './env.ts';

const DATABASE_URL = 'postgres://user:pass@localhost:5432/db';

describe('dbSchema', () => {
  it.each([DATABASE_URL, 'postgresql://user:pass@db.example.com/db?sslmode=require'])(
    'accepts %s',
    (url) => {
      expect(loadEnv(dbSchema, { DATABASE_URL: url })).toEqual({ DATABASE_URL: url });
    },
  );

  it.each([
    'localhost:5432/db',
    'mysql://user:pass@localhost/db',
    'postgres:///db',
    'postgres://user:pass@/db?host=/var/run/postgresql',
  ])('refuses %s and shows the form it needs, once', (url) => {
    expect(() => loadEnv(dbSchema, { DATABASE_URL: url })).toThrow(
      'variables:\n✖ DATABASE_URL: must look like postgres://user:password@host:5432/database\nCopy',
    );
  });

  it('says when it is missing', () => {
    expect(() => loadEnv(dbSchema, {})).toThrow('✖ DATABASE_URL: missing');
  });
});

describe('migrateSchema', () => {
  it.each([
    ['5433', 5433],
    [undefined, undefined],
  ])('reads POSTGRES_PORT=%s as %s', (value, expected) => {
    const env = loadEnv(migrateSchema, { DATABASE_URL, POSTGRES_PORT: value });
    expect(env.POSTGRES_PORT).toBe(expected);
  });
});
