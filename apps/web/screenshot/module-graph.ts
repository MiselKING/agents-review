import { isAbsolute, join, relative } from 'node:path';

import { build, type Plugin } from 'vite';

import type { ModuleGraph } from './affected.ts';

/**
 * The web app's modules and what each imports, from the same Vite build the app uses. Nothing
 * is written to disk. Paths are from `repoRoot`, with `/`; packages in node_modules are left out.
 */
export async function webModuleGraph(webDir: string, repoRoot: string): Promise<ModuleGraph> {
  const toRepoPath = (id: string) => {
    const file = id.split('?')[0] ?? '';
    if (!isAbsolute(file)) return undefined;
    const path = relative(repoRoot, file).replaceAll('\\', '/');
    return path.startsWith('..') || path.includes('node_modules/') ? undefined : path;
  };

  const graph = new Map<string, string[]>();
  const recordGraph: Plugin = {
    name: 'screenshot-module-graph',
    buildEnd() {
      for (const id of this.getModuleIds()) {
        const from = toRepoPath(id);
        const info = this.getModuleInfo(id);
        if (from === undefined || !info) continue;
        const imports = [...info.importedIds, ...info.dynamicallyImportedIds]
          .map(toRepoPath)
          .filter((path) => path !== undefined);
        graph.set(from, [...new Set(imports)]);
      }
    },
  };

  await build({
    root: webDir,
    configFile: join(webDir, 'vite.config.ts'),
    logLevel: 'silent',
    build: { write: false },
    plugins: [recordGraph],
  });
  return graph;
}
