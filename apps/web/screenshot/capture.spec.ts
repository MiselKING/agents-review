import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { test } from '@playwright/test';

import { capturePage } from './capture.ts';
import { fileName, isSide, settingsFromEnv } from './options.ts';
import { pageById, type Fixture } from './pages.ts';

const settings = settingsFromEnv(process.env);

function fixtureFromEnv(): Fixture {
  const audienceId = process.env.SCREENSHOT_AUDIENCE_ID;
  const audienceName = process.env.SCREENSHOT_AUDIENCE_NAME;
  if (!audienceId || !audienceName)
    throw new Error('The global setup did not create the audience.');
  return { audienceId, audienceName };
}

for (const id of settings.pages) {
  test(id, async ({ page }, testInfo) => {
    const side = testInfo.project.name;
    if (!isSide(side)) throw new Error(`Unknown project: ${side}`);
    const png = await capturePage(page, pageById(id), fixtureFromEnv());
    await writeFile(join(settings.outDir, fileName(id, side)), png);
  });
}
