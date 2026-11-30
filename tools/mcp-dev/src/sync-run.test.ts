import { createDb } from '@agents-review/db';
import { afterAll, describe, expect, it } from 'vitest';

import { isUnreachable, readSyncRun } from './sync-run.ts';

// Port 1 on this machine refuses connections, so no Postgres is needed.
const url = 'postgres://user:pass@127.0.0.1:1/nothing';
const { db, pool } = createDb(url, { connectionTimeoutMillis: 2000 });
afterAll(() => pool.end());

describe('readSyncRun', () => {
  it('says the database cannot be reached, without the password', async () => {
    const result = await readSyncRun(db, url, {});
    expect(result).toEqual({
      text: "Can't reach the database at 127.0.0.1:1/nothing. Is Postgres running (docker compose up -d)?",
      isError: true,
    });
  });
});

describe('isUnreachable', () => {
  it('finds a connection error in causes and aggregate errors', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    expect(isUnreachable(new Error('query failed', { cause: refused }))).toBe(true);
    expect(isUnreachable(new AggregateError([refused]))).toBe(true);
    expect(isUnreachable(new Error('Connection terminated due to connection timeout'))).toBe(true);
    expect(isUnreachable(Object.assign(new Error('read-only'), { code: '25006' }))).toBe(false);
  });
});
