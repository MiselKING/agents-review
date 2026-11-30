import { type BrowserContextOptions, expect, type Page } from '@playwright/test';

import type { Fixture, ScreenshotPage } from './pages.ts';

/** The same browser for every capture, so a before/after pair differs only by the change. */
export const CAPTURE_CONTEXT = {
  viewport: { width: 1280, height: 800 },
  deviceScaleFactor: 1,
  locale: 'en-US',
  timezoneId: 'UTC',
  colorScheme: 'light',
  reducedMotion: 'reduce',
} as const satisfies BrowserContextOptions;

/** What `Date.now()` returns in the page. */
export const FIXED_NOW = new Date('2026-06-15T12:00:00Z');

const BUSY_TEXT = /Loading[^…]*…|Counting…|Updating…/;

/** Opens the page, waits until it shows its data, and returns a full-page PNG. */
export async function capturePage(
  page: Page,
  target: ScreenshotPage,
  fixture: Fixture,
): Promise<Buffer> {
  await page.clock.setFixedTime(FIXED_NOW);
  await page.goto(target.path(fixture));

  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await expect(target.content(page)).toBeVisible();
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
  await expect(page.getByText(BUSY_TEXT)).toHaveCount(0);
  await expect(page.getByPlaceholder(BUSY_TEXT)).toHaveCount(0);

  return page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
}
