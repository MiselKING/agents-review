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
  it.each([
    'postgres://user:s3cret@localhost:5433/agents_review',
    'postgres://user:s3cret@LOCALHOST/agents_review',
    'postgres://user:s3cret@127.0.0.1:5432/agents_review',
    'postgres://user:s3cret@[::1]:5432/agents_review',
    'postgres://user:s3cret@postgres:5432/agents_review',
    'postgres:///agents_review?host=/var/run/postgresql',
  ])('allows the local database %s', (databaseUrl) => {
    expect(findNonLocalDatabase(databaseUrl)).toBeUndefined();
  });

  it.each([
    'postgres://user:s3cret@db.example.com:5432/agents_review',
    'postgres://user:s3cret@10.0.0.5:5432/agents_review',
    'postgres://user:s3cret@localhost.example.com/agents_review',
  ])('refuses %s, without showing the credentials', (databaseUrl) => {
    const message = findNonLocalDatabase(databaseUrl);
    expect(message).toMatch(/only runs against a local database/);
    expect(message).not.toContain('s3cret');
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
