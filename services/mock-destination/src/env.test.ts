import { loadEnv } from '@agents-review/shared/env';
import { describe, expect, it } from 'vitest';

import { envSchema } from './env.ts';

const valid = {
  MOCK_DESTINATION_PORT: '4100',
  MOCK_DESTINATION_FAILURE_RATE: '0.2',
  MOCK_DESTINATION_RATE_LIMIT_PER_SECOND: '5',
};

describe('envSchema', () => {
  it('reads all three settings', () => {
    expect(loadEnv(envSchema, valid)).toEqual({
      MOCK_DESTINATION_PORT: 4100,
      MOCK_DESTINATION_FAILURE_RATE: 0.2,
      MOCK_DESTINATION_RATE_LIMIT_PER_SECOND: 5,
    });
  });

  it('accepts the edges: no failures and no rate limit', () => {
    expect(
      loadEnv(envSchema, {
        ...valid,
        MOCK_DESTINATION_FAILURE_RATE: '0',
        MOCK_DESTINATION_RATE_LIMIT_PER_SECOND: '0',
      }),
    ).toMatchObject({
      MOCK_DESTINATION_FAILURE_RATE: 0,
      MOCK_DESTINATION_RATE_LIMIT_PER_SECOND: 0,
    });
  });

  it.each([
    'MOCK_DESTINATION_PORT',
    'MOCK_DESTINATION_FAILURE_RATE',
    'MOCK_DESTINATION_RATE_LIMIT_PER_SECOND',
  ])('names %s when it is missing', (name) => {
    expect(() => loadEnv(envSchema, { ...valid, [name]: undefined })).toThrow(`✖ ${name}: missing`);
  });

  it.each([
    ['MOCK_DESTINATION_FAILURE_RATE', '1.5', 'must be a number from 0 to 1'],
    ['MOCK_DESTINATION_FAILURE_RATE', '-0.1', 'must be a number from 0 to 1'],
    ['MOCK_DESTINATION_FAILURE_RATE', 'often', 'must be a number from 0 to 1'],
    ['MOCK_DESTINATION_FAILURE_RATE', ' ', 'missing'],
    ['MOCK_DESTINATION_RATE_LIMIT_PER_SECOND', '2.5', 'must be a whole number from 0 to 100000'],
    ['MOCK_DESTINATION_RATE_LIMIT_PER_SECOND', '-1', 'must be a whole number from 0 to 100000'],
    ['MOCK_DESTINATION_RATE_LIMIT_PER_SECOND', '-2.5', 'must be a whole number from 0 to 100000'],
    ['MOCK_DESTINATION_RATE_LIMIT_PER_SECOND', '100001', 'must be a whole number from 0 to 100000'],
    ['MOCK_DESTINATION_RATE_LIMIT_PER_SECOND', 'many', 'must be a whole number from 0 to 100000'],
    ['MOCK_DESTINATION_PORT', '0', 'must be a port number from 1 to 65535'],
  ])('explains %s=%j in one line', (name, value, rule) => {
    expect(() => loadEnv(envSchema, { ...valid, [name]: value })).toThrow(
      `variables:\n✖ ${name}: ${rule}\nCopy`,
    );
  });
});
