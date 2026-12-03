import { expect, test } from '@playwright/test';

import { CAPTURE_CONTEXT, capturePage } from '../screenshot/capture';
import { pageById } from '../screenshot/pages';
import { archiveCreatedAudiences, createAudience, uniqueName } from './helpers';

test.afterEach(async ({ request }) => {
  await archiveCreatedAudiences(request);
});

// Only pages whose data no other test changes: the audience list and run history change
// while other tests run in parallel.
for (const id of ['new-audience', 'edit-audience', 'members'] as const) {
  test(`captures ${id} the same way twice`, async ({ browser, request, baseURL }) => {
    const audienceName = uniqueName(id);
    const fixture = { audienceId: await createAudience(request, audienceName), audienceName };

    const capture = async () => {
      const context = await browser.newContext({ ...CAPTURE_CONTEXT, baseURL });
      try {
        return await capturePage(await context.newPage(), pageById(id), fixture);
      } finally {
        await context.close();
      }
    };
    const first = await capture();
    const second = await capture();

    expect(second.equals(first), 'the two captures differ').toBe(true);
  });
}
