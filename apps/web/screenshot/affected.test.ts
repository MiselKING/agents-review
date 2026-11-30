import { describe, expect, it } from 'vitest';

import { type ModuleGraph, reachable, selectPages } from './affected.ts';
import { PAGE_IDS } from './pages.ts';

const src = (file: string) => `apps/web/src/${file}`;

// The app's shape: the entry loads the layout and the router, which loads every page.
const graph: ModuleGraph = new Map([
  ['apps/web/index.html', [src('main.tsx')]],
  [src('main.tsx'), [src('index.css'), src('router.tsx')]],
  [src('index.css'), []],
  [
    src('router.tsx'),
    [
      src('layout/AppLayout.tsx'),
      src('audiences/AudienceListPage.tsx'),
      src('audiences/AudienceBuilderPage.tsx'),
      src('audiences/AudienceMembersPage.tsx'),
      src('runs/RunHistoryPage.tsx'),
    ],
  ],
  [src('layout/AppLayout.tsx'), [src('ui/states.tsx')]],
  [src('ui/states.tsx'), [src('ui/Button.tsx')]],
  [src('ui/Button.tsx'), []],
  [src('ui/Pager.tsx'), [src('ui/Button.tsx')]],
  [
    src('audiences/AudienceListPage.tsx'),
    [src('audiences/SyncNowButton.tsx'), src('ui/states.tsx')],
  ],
  [src('audiences/SyncNowButton.tsx'), [src('runs/api.ts')]],
  [src('audiences/AudienceBuilderPage.tsx'), [src('audiences/MemberCountPreview.tsx')]],
  [src('audiences/MemberCountPreview.tsx'), []],
  [src('audiences/AudienceMembersPage.tsx'), [src('ui/Pager.tsx')]],
  [
    src('runs/RunHistoryPage.tsx'),
    [src('runs/api.ts'), src('runs/format.ts'), src('ui/Pager.tsx')],
  ],
  [src('runs/api.ts'), []],
  [src('runs/format.ts'), []],
]);

describe('reachable', () => {
  it('follows imports, but not into the modules to stop at', () => {
    const stopAt = new Set([src('audiences/AudienceListPage.tsx'), src('runs/RunHistoryPage.tsx')]);
    const modules = reachable(graph, src('router.tsx'), stopAt);
    expect(modules).toContain(src('ui/Button.tsx'));
    expect(modules).not.toContain(src('audiences/AudienceListPage.tsx'));
    expect(modules).not.toContain(src('runs/format.ts'));
  });
});

describe('selectPages', () => {
  it.each([
    [[src('audiences/MemberCountPreview.tsx')], ['new-audience', 'edit-audience']],
    [[src('runs/format.ts')], ['run-history']],
    [[src('runs/api.ts')], ['audience-list', 'run-history']],
    [[src('ui/Pager.tsx')], ['members', 'run-history']],
    [
      [src('runs/format.ts'), src('audiences/AudienceMembersPage.tsx')],
      ['members', 'run-history'],
    ],
  ])('picks the pages that import %j', (changed, pages) => {
    expect(selectPages(changed, graph).pages).toEqual(pages);
  });

  it.each([
    src('index.css'),
    src('router.tsx'),
    src('layout/AppLayout.tsx'),
    src('ui/states.tsx'),
    src('ui/Button.tsx'),
  ])('picks every page when every page loads %s', (file) => {
    const selection = selectPages([file], graph);
    expect(selection.pages).toEqual(PAGE_IDS);
    expect(selection.reasons).toEqual([`${file}: every page loads it.`]);
  });

  it.each([
    'apps/api/src/resolvers.ts',
    'packages/db/src/sync-runs.ts',
    'packages/shared/schema.graphql',
  ])('picks every page for the backend file %s', (file) => {
    const selection = selectPages([file], graph);
    expect(selection.pages).toEqual(PAGE_IDS);
    expect(selection.reasons[0]).toMatch(/backend code/);
  });

  it.each([
    'pnpm-lock.yaml',
    'package.json',
    'apps/web/vite.config.ts',
    'apps/web/screenshot/capture.ts',
    'docker-compose.yml',
  ])("picks every page for %s, which the module graph doesn't show", (file) => {
    const selection = selectPages([file], graph);
    expect(selection.pages).toEqual(PAGE_IDS);
    expect(selection.reasons[0]).toMatch(/can't tell/);
  });

  it.each([
    src('runs/format.test.ts'),
    src('test/render.tsx'),
    'apps/web/e2e/runs.spec.ts',
    'apps/api/src/sync-runs.db.test.ts',
    'apps/web/screenshot/options.test.ts',
    'README.md',
    'docs/_project-plan.md',
    '.claude/skills/screenshot-ui/SKILL.md',
    '.github/workflows/ci.yml',
    'services/sync-worker/src/worker.ts',
    'tools/mcp-dev/src/server.ts',
    'renovate.json',
    'apps/web/playwright.config.ts',
    src('unused/Leftover.tsx'),
  ])('picks no page for %s', (file) => {
    expect(selectPages([file], graph)).toEqual({ pages: [], reasons: [] });
  });

  it('picks every page when the graph lacks a page component', () => {
    const partial = new Map(graph);
    partial.delete(src('runs/RunHistoryPage.tsx'));
    const selection = selectPages([src('runs/format.ts')], partial);
    expect(selection.pages).toEqual(PAGE_IDS);
    expect(selection.reasons[0]).toMatch(/lacks apps\/web\/src\/runs\/RunHistoryPage\.tsx/);
  });
});
