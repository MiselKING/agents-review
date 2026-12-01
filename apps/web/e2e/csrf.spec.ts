import { expect, test } from '@playwright/test';

import { archiveCreatedAudiences, createAudience, uniqueName } from './helpers';

test.afterEach(async ({ request }) => {
  await archiveCreatedAudiences(request);
});

// What a form on another site can send through the web app's /graphql proxy without a preflight.
test('refuses cross-site form posts through the proxy and keeps the audience', async ({
  page,
  request,
}) => {
  const name = uniqueName('csrf');
  const id = await createAudience(request, name);
  const query = `mutation { archiveAudience(id: "${id}") { id } }`;
  const headers = { origin: 'https://evil.example' };

  const formPost = await request.post('/graphql', { headers, form: { query } });
  expect(formPost.status()).toBe(403);
  const multipartPost = await request.post('/graphql', {
    headers,
    multipart: { operations: JSON.stringify({ query }), map: '{}' },
  });
  expect(multipartPost.status()).toBe(403);

  await page.goto('/');
  await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
});
