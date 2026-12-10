import { createDb } from '@agents-review/db';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { createApi } from './yoga.ts';

// The pool only connects on the first query: `hello` makes none, and the failing query is faked.
const { db, pool } = createDb('postgres://unused@localhost:1/unused');
afterAll(() => pool.end());

const ENDPOINT = 'http://localhost/graphql';
const OTHER_SITE = 'https://evil.example';
const ARCHIVE = 'mutation { archiveAudience(id: "1") { id } }';

const request = (
  init: RequestInit = {},
  url = ENDPOINT,
  options: Parameters<typeof createApi>[1] = {},
) => createApi(db, options).fetch(url, init);

it('answers the hello query', async () => {
  const response = await request({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ hello }' }),
  });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ data: { hello: 'Hello from the API' } });
});

it('logs why a query failed, and tells the client nothing about it', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const query = vi.spyOn(pool, 'query').mockImplementation(() => {
    throw new Error('terminating connection');
  });
  const response = await request({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ audiences { id } }' }),
  });
  const body = await response.text();
  const lines = logged.mock.calls.flat();
  logged.mockRestore();
  query.mockRestore();

  expect(lines).toContain('Query failed: terminating connection');
  expect(body).toContain('Unexpected error.');
  expect(body).not.toContain('terminating connection');
});

// A page on another site can send these without a CORS preflight, so they must never run an operation.
describe('requests a cross-site page can send without a preflight', () => {
  it('refuses a form-encoded POST', async () => {
    const response = await request({
      method: 'POST',
      headers: { origin: OTHER_SITE, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ query: ARCHIVE }).toString(),
    });
    expect(response.status).toBe(403);
  });

  it('refuses a multipart POST', async () => {
    const form = new FormData();
    form.set('operations', JSON.stringify({ query: ARCHIVE }));
    form.set('map', '{}');
    const response = await request({ method: 'POST', headers: { origin: OTHER_SITE }, body: form });
    expect(response.status).toBe(403);
  });

  it('refuses a text/plain POST', async () => {
    const response = await request({
      method: 'POST',
      headers: { origin: OTHER_SITE, 'content-type': 'text/plain' },
      body: JSON.stringify({ query: ARCHIVE }),
    });
    expect(response.ok).toBe(false);
  });

  it('refuses a GET query', async () => {
    const response = await request(
      { headers: { origin: OTHER_SITE } },
      `${ENDPOINT}?query=${encodeURIComponent('{ hello }')}`,
    );
    expect(response.status).toBe(403);
  });
});

describe('CORS', () => {
  it("doesn't allow another site in a preflight", async () => {
    const response = await request({
      method: 'OPTIONS',
      headers: {
        origin: OTHER_SITE,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });
});

describe('requests that still work', () => {
  it('answers a JSON POST with a charset', async () => {
    const response = await request({
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ query: '{ hello }' }),
    });
    expect(response.status).toBe(200);
  });

  it('answers a GET query that carries the CSRF header', async () => {
    const response = await request(
      { headers: { 'x-graphql-yoga-csrf': '1' } },
      `${ENDPOINT}?query=${encodeURIComponent('{ hello }')}`,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { hello: 'Hello from the API' } });
  });

  it('serves the GraphiQL page when it is turned on', async () => {
    const response = await request({ headers: { accept: 'text/html' } }, ENDPOINT, {
      graphiql: true,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^text\/html/);
  });
});

describe('what the API shows besides GraphQL', () => {
  it('serves no GraphiQL page unless it is turned on', async () => {
    const response = await request({ headers: { accept: 'text/html' } });
    expect(response.headers.get('content-type') ?? '').not.toMatch(/^text\/html/);
    expect(await response.text()).not.toMatch(/graphiql/i);
  });

  it('answers any other path with a plain 404', async () => {
    const response = await request(
      { headers: { accept: 'text/html' } },
      'http://localhost/anything',
    );
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type') ?? '').not.toMatch(/^text\/html/);
    expect(await response.text()).toBe('');
  });

  it('keeps the liveness check', async () => {
    const response = await request({}, 'http://localhost/health');
    expect(response.status).toBe(200);
  });
});
