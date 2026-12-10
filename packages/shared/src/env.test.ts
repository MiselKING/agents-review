import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { type Env, loadEnv, port } from './env.ts';

const schema = z.object({
  PORT: port,
  URL: z.url(),
  FLAG: z.stringbool(),
  OPTIONAL_PORT: port.optional(),
});
const valid = { PORT: '4000', URL: 'http://localhost', FLAG: 'true' };

function errorOf(source: Env): string {
  try {
    loadEnv(schema, source);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('Expected an error.');
}

describe('loadEnv', () => {
  it('returns the typed values, without variables the schema does not list', () => {
    expect(loadEnv(schema, { ...valid, OTHER: 'x' })).toEqual({
      PORT: 4000,
      URL: 'http://localhost',
      FLAG: true,
    });
  });

  it('finds a variable set in other letter case where the system does, as Windows does', () => {
    // Like process.env on Windows: listed as it was set, found in any case.
    const windowsEnv = new Proxy<Env>(
      { URL: valid.URL, FLAG: valid.FLAG, Port: '4000' },
      { get: (env, name) => (name === 'PORT' ? env.Port : env[String(name)]) },
    );
    expect(loadEnv(schema, windowsEnv).PORT).toBe(4000);
  });

  it('drops spaces and line breaks around a value', () => {
    expect(loadEnv(schema, { PORT: ' 4000', URL: 'http://localhost\n', FLAG: ' true ' })).toEqual({
      PORT: 4000,
      URL: 'http://localhost',
      FLAG: true,
    });
  });

  it('names every missing or invalid variable in one error, with the .env.example hint', () => {
    expect(errorOf({ PORT: 'abc', OPTIONAL_PORT: '0' }).split('\n')).toEqual([
      'Invalid environment variables:',
      '✖ PORT: must be a port number from 1 to 65535',
      '✖ URL: missing',
      '✖ FLAG: missing',
      '✖ OPTIONAL_PORT: must be a port number from 1 to 65535',
      expect.stringContaining('.env.example'),
    ]);
  });

  it.each(['', ' ', undefined])('counts %j as missing', (value) => {
    expect(errorOf({ ...valid, PORT: value })).toContain('✖ PORT: missing\n');
    expect(loadEnv(schema, { ...valid, OPTIONAL_PORT: value }).OPTIONAL_PORT).toBeUndefined();
  });

  it('never puts a value in the error', () => {
    // An unclosed IPv6 bracket: the URL parser's own error would include the password.
    const message = errorOf({ PORT: 's3cret', URL: 'postgres://u:s3cret@[::1/db', FLAG: 's3cret' });
    expect(message).not.toContain('s3cret');
  });
});

describe('port', () => {
  it.each(['0', '65536', 'abc', '40.5'])('rejects %s', (value) => {
    expect(port.safeParse(value).success).toBe(false);
  });
});
