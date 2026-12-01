import { describe, expect, it } from 'vitest';

import { describeDatabaseUrl, findNonLocalDatabase, findPortMismatch } from './url.ts';

const url = 'postgres://user:s3cret@localhost:5433/agents_review';

describe('describeDatabaseUrl', () => {
  it('shows host, port and database without credentials', () => {
    const described = describeDatabaseUrl(url);
    expect(described).toBe('localhost:5433/agents_review');
    expect(described).not.toContain('s3cret');
    expect(described).not.toContain('user');
  });

  it('falls back to the default port', () => {
    expect(describeDatabaseUrl('postgres://localhost/db')).toBe('localhost:5432/db');
  });
});

describe('findNonLocalDatabase', () => {
  const noEnv = {};

  it.each([
    'postgres://user:s3cret@localhost:5433/agents_review',
    'postgres://user:s3cret@LOCALHOST/agents_review',
    'postgres://user:s3cret@127.0.0.1:5432/agents_review',
    'postgres://user:s3cret@[::1]:5432/agents_review',
    'postgres://user:s3cret@postgres:5432/agents_review',
    'postgres:///agents_review?host=/var/run/postgresql',
    'postgres://user:s3cret@%2Fvar%2Frun%2Fpostgresql/agents_review',
    'postgres://user:s3cret@db.example.com/agents_review?host=localhost',
    'postgresql://user:s3cret@localhost:5432/agents_review',
    // No host anywhere: pg connects to localhost.
    'postgres:///agents_review',
  ])('allows the local database %s', (databaseUrl) => {
    expect(findNonLocalDatabase(databaseUrl, noEnv)).toBeUndefined();
  });

  it.each([
    ['postgres://user:s3cret@db.example.com:5432/agents_review', 'db.example.com'],
    ['postgres://user:s3cret@10.0.0.5:5432/agents_review', '10.0.0.5'],
    ['postgres://user:s3cret@localhost.example.com/agents_review', 'localhost.example.com'],
    // pg takes the host from the query string over the one in the URL.
    ['postgres://user:s3cret@localhost/agents_review?host=db.example.com', 'db.example.com'],
    ['postgres:///agents_review?host=db.example.com', 'db.example.com'],
  ])('refuses %s, naming the host without the credentials', (databaseUrl, host) => {
    const message = findNonLocalDatabase(databaseUrl, noEnv);
    expect(message).toMatch(/only runs against a local database/);
    expect(message).toContain(`points to ${host}.`);
    expect(message).not.toContain('s3cret');
  });

  it.each([
    // pg reads a socket: URL's host from its path, so this one connects to db.example.com over TCP.
    'socket:db.example.com?db=agents_review',
    'SOCKET:db.example.com?db=agents_review',
    'socket://user:s3cret@localhost/db.example.com?db=agents_review',
    'mysql://user:s3cret@localhost/agents_review',
    'http://user:s3cret@localhost/agents_review',
  ])('refuses %s, since only postgres: and postgresql: URLs are checked', (databaseUrl) => {
    const message = findNonLocalDatabase(databaseUrl, noEnv);
    expect(message).toBeDefined();
    expect(message).toMatch(/only runs against a local database/);
    expect(message).not.toContain('s3cret');
  });

  it('refuses more than one host parameter, since pg connects to the last one', () => {
    const message = findNonLocalDatabase(
      'postgres://user:s3cret@localhost/agents_review?host=localhost&host=db.example.com',
      noEnv,
    );
    expect(message).toMatch(/more than one host parameter/);
  });

  it("refuses a URL it can't read, without repeating it", () => {
    const message = findNonLocalDatabase(
      'postgres://user:s3cret@/agents_review?host=/var/run/postgresql',
      noEnv,
    );
    expect(message).toMatch(/isn't a URL this check can read/);
    expect(message).not.toContain('s3cret');
  });

  it('uses PGHOST when the URL has no host, as pg does', () => {
    const noHost = 'postgres:///agents_review';
    expect(findNonLocalDatabase(noHost, { PGHOST: 'db.example.com' })).toMatch(/db\.example\.com/);
    expect(findNonLocalDatabase(noHost, { PGHOST: 'localhost' })).toBeUndefined();
  });
});

describe('findPortMismatch', () => {
  it('passes when the ports match or POSTGRES_PORT is unset', () => {
    expect(findPortMismatch(url, '5433')).toBeUndefined();
    expect(findPortMismatch(url, undefined)).toBeUndefined();
  });

  it('reports both ports when they differ', () => {
    expect(findPortMismatch(url, '5432')).toMatch(/port 5433 but POSTGRES_PORT is 5432/);
  });
});
