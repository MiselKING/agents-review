import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { routes } from '../src/router';
import { PAGES } from './pages.ts';

const fixture = { audienceId: '42', audienceName: '[screenshot] Test' };
const webDir = join(import.meta.dirname, '..');

describe('PAGES', () => {
  it('covers every route of the web app', () => {
    const appRoutes = routes.flatMap((route) => route.children.map((child) => child.path));
    expect(PAGES.map((page) => page.route).toSorted()).toEqual(appRoutes.toSorted());
  });

  it("builds each page's address from its route", () => {
    for (const page of PAGES) {
      expect(page.path(fixture)).toBe(page.route.replace(':id', fixture.audienceId));
    }
  });

  it('names component files that exist', () => {
    for (const page of PAGES) expect(existsSync(join(webDir, page.component))).toBe(true);
  });

  it('has unique ids that are safe in file names', () => {
    const ids = PAGES.map((page) => page.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });
});
