import { createDb } from '@agents-review/db';
import { afterAll, describe, expect, it } from 'vitest';

import { createApi } from './yoga.ts';

// The pool only connects on the first query, and `hello` makes none.
const { db, pool } = createDb('postgres://unused@localhost:1/unused');
afterAll(() => pool.end());

const ENDPOINT = 'http://localhost/graphql';
const OTHER_SITE = 'https://evil.example';
const ARCHIVE = 'mutation { archiveAudience(id: "1") { id } }';

const request = (init: RequestInit = {}, url = ENDPOINT) => createApi(db).fetch(url, init);

it('answers the hello query', async () => {
  const response = await request({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ hello }' }),
  });

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ data: { hello: 'Hello from the API' } });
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

  it('serves the GraphiQL page', async () => {
    const response = await request({ headers: { accept: 'text/html' } });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toMatch(/^text\/html/);
  });
});
