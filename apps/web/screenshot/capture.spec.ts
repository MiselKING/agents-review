import { existsSync } from 'node:fs';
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
    const target = pageById(id);
    // A page the change adds has nothing to capture in the base; the manifest shows no "before".
    test.skip(
      side === 'before' &&
        settings.before !== undefined &&
        !existsSync(join(settings.before.dir, 'apps', 'web', target.component)),
      `New page: ${target.component} isn't in the base commit.`,
    );
    const png = await capturePage(page, target, fixtureFromEnv());
    await writeFile(join(settings.outDir, fileName(id, side)), png);
  });
}
