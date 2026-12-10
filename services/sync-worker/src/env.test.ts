import { loadEnv } from '@agents-review/shared/env';
import { describe, expect, it } from 'vitest';

import { envSchema } from './env.ts';

const valid = {
  DATABASE_URL: 'postgres://worker@localhost:5432/db',
  SYNC_DESTINATION_URL: 'http://localhost:4100',
};

describe('envSchema', () => {
  it('reads only what the worker needs', () => {
    expect(loadEnv(envSchema, { ...valid, API_PORT: '4000' })).toEqual(valid);
  });

  it('names the destination when it is missing', () => {
    expect(() => loadEnv(envSchema, { DATABASE_URL: valid.DATABASE_URL })).toThrow(
      '✖ SYNC_DESTINATION_URL: missing',
    );
  });

  it.each(['localhost:4100', 'not a url', 'ftp://example.com'])(
    'names the destination when the value "%s" is invalid',
    (value) => {
      expect(() => loadEnv(envSchema, { ...valid, SYNC_DESTINATION_URL: value })).toThrow(
        '✖ SYNC_DESTINATION_URL: must be an http or https URL',
      );
    },
  );
});
