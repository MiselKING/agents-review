import { PAGE_IDS, PAGES, type PageId } from './pages.ts';

/** What each module imports, statically or dynamically. Paths from the repo root, with `/`. */
export type ModuleGraph = ReadonlyMap<string, readonly string[]>;

export interface Selection {
  pages: PageId[];
  /** Why each page was picked, one line per deciding file, for the person reading the output. */
  reasons: string[];
}

const WEB = 'apps/web/';
const ENTRY = `${WEB}index.html`;

// Can't change how a page looks: tests, docs, agent and CI config, and the services and tools
// the screenshots don't run.
const NO_PAGE = [
  /\.(test|spec)\.tsx?$/,
  /(^|\/)(e2e|test)\//,
  /\.md$/,
  /^(docs|services|tools|\.claude|\.github|\.githooks|\.devcontainer)\//,
  /^(\.gitignore|\.gitattributes|\.oxlintrc\.json|\.oxfmtrc\.json|\.coderabbit\.yaml|\.mcp\.json|\.nvmrc|renovate\.json|turbo\.json|codegen\.ts)$/,
  /^apps\/web\/(playwright|vitest)\.config\.ts$/,
];

// The pages show live data from the API, so backend code can change any page.
const BACKEND = [/^apps\/api\//, /^packages\//];

/** Every module reachable from `entry`, without going into the modules in `stopAt`. */
export function reachable(
  graph: ModuleGraph,
  entry: string,
  stopAt: ReadonlySet<string> = new Set(),
): Set<string> {
  const seen = new Set<string>();
  const queue = [entry];
  for (let module = queue.pop(); module !== undefined; module = queue.pop()) {
    if (seen.has(module) || (module !== entry && stopAt.has(module))) continue;
    seen.add(module);
    queue.push(...(graph.get(module) ?? []));
  }
  return seen;
}

/** The pages that the changed files can affect, and why. When in doubt, every page. */
export function selectPages(changed: readonly string[], graph: ModuleGraph): Selection {
  const reasons: string[] = [];
  const picked = new Set<PageId>();
  const pickAll = (reason: string) => {
    for (const id of PAGE_IDS) picked.add(id);
    reasons.push(reason);
  };

  const components = new Set(PAGES.map((page) => `${WEB}${page.component}`));
  const missing = [ENTRY, ...components].filter((module) => !graph.has(module));
  if (missing.length > 0) {
    pickAll(`The module graph lacks ${missing.join(', ')}, so it can't tell: every page.`);
    return { pages: [...PAGE_IDS], reasons };
  }

  // What every page loads: the entry and the layout, without going into the pages themselves.
  const shell = reachable(graph, ENTRY, components);
  const trees = PAGES.map((page) => ({
    id: page.id,
    modules: reachable(graph, `${WEB}${page.component}`),
  }));

  for (const file of changed) {
    if (NO_PAGE.some((pattern) => pattern.test(file))) continue;
    if (BACKEND.some((pattern) => pattern.test(file))) {
      pickAll(`${file}: backend code, which can change what any page shows.`);
    } else if (shell.has(file)) {
      pickAll(`${file}: every page loads it.`);
    } else {
      const using = trees.filter((tree) => tree.modules.has(file)).map((tree) => tree.id);
      if (using.length > 0) {
        for (const id of using) picked.add(id);
        reasons.push(`${file}: used by ${using.join(', ')}.`);
      } else if (!file.startsWith(`${WEB}src/`)) {
        pickAll(`${file}: outside the web app's code, so it can't tell which pages: every page.`);
      }
      // A file in src/ that no page imports can't change a page.
    }
  }
  return { pages: PAGE_IDS.filter((id) => picked.has(id)), reasons };
}
