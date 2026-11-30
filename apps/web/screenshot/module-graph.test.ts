// @vitest-environment node
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { webModuleGraph } from './module-graph.ts';
import { PAGES } from './pages.ts';

const webDir = join(import.meta.dirname, '..');
const repoRoot = join(webDir, '../..');

// A real Vite build: checks that the plugin hooks still give the graph after a Vite upgrade.
describe('webModuleGraph', () => {
  it("has the app's entry, every page and their imports, from the repo root", async () => {
    const graph = await webModuleGraph(webDir, repoRoot);

    expect(graph.get('apps/web/index.html')).toContain('apps/web/src/main.tsx');
    expect(graph.get('apps/web/src/main.tsx')).toContain('apps/web/src/index.css');
    // A page the router loads lazily.
    expect(graph.get('apps/web/src/router.tsx')).toContain('apps/web/src/runs/RunHistoryPage.tsx');
    expect(graph.get('apps/web/src/audiences/SyncNowButton.tsx')).toContain(
      'apps/web/src/runs/api.ts',
    );
    for (const page of PAGES) expect(graph.has(`apps/web/${page.component}`)).toBe(true);
    expect([...graph.keys()].filter((path) => path.includes('node_modules'))).toEqual([]);
  }, 30_000);
});
