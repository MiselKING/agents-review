import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type Selection, selectPages } from './affected.ts';
import {
  buildComment,
  buildManifest,
  COMMENT_FILE,
  differingPages,
  type Revisions,
  revisionsOf,
  staleImages,
} from './manifest.ts';
import { webModuleGraph } from './module-graph.ts';
import {
  fileName,
  type Options,
  parseOptions,
  type RunSettings,
  settingsToEnv,
  defaultBase,
  USAGE,
  UsageError,
} from './options.ts';
import { PAGE_IDS, pageById } from './pages.ts';

const webDir = resolve(import.meta.dirname, '..');
const repoRoot = resolve(webDir, '../..');
const outDir = join(repoRoot, 'screenshots');
const baseDir = join(repoRoot, '.screenshot-base');
const manifestFile = join(outDir, 'manifest.json');

const git = (args: string[], cwd = repoRoot) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function hasRef(ref: string): boolean {
  try {
    git(['rev-parse', '--verify', '--quiet', ref]);
    return true;
  } catch {
    return false;
  }
}

function mergeBase(ref: string): string {
  try {
    return git(['merge-base', 'HEAD', git(['rev-parse', '--verify', `${ref}^{commit}`])]);
  } catch {
    throw new UsageError(
      `No merge base between HEAD and "${ref}". Pass an existing branch or commit with --base.`,
    );
  }
}

const gitList = (args: string[]) => git(args).split('\0').filter(Boolean);

/** Tracked files that differ from `commit`, staged or not, and new files git doesn't ignore. */
function changedFiles(commit: string): string[] {
  return [
    ...new Set([
      ...gitList(['diff', '--name-only', '--no-renames', '-z', commit, '--']),
      ...gitList(['ls-files', '--others', '--exclude-standard', '-z']),
    ]),
  ];
}

/** Whether `dir` is the top folder of its own git worktree, not a plain folder in this one. */
function isOwnWorktree(dir: string): boolean {
  if (!existsSync(join(dir, '.git'))) return false;
  try {
    return git(['rev-parse', '--show-prefix'], dir) === '';
  } catch {
    return false;
  }
}

/** Checks out `commit` in .screenshot-base and installs its packages. */
function prepareBase(commit: string): void {
  if (existsSync(baseDir)) {
    // Without this check, git in a folder that isn't a worktree acts on the main checkout.
    if (!isOwnWorktree(baseDir)) {
      throw new Error(
        `${baseDir} is not a git worktree. Delete the folder and run the command again.`,
      );
    }
    git(['checkout', '--quiet', '--detach', '--force', commit], baseDir);
  } else {
    // Forgets a .screenshot-base that was deleted by hand, so it can be added again.
    git(['worktree', 'prune']);
    git(['worktree', 'add', '--quiet', '--detach', baseDir, commit]);
  }

  console.log(`Installing packages for "before" (${commit.slice(0, 7)}) in .screenshot-base…`);
  // A fixed command: Windows needs a shell to run pnpm's .cmd shim.
  const install = spawnSync('pnpm install --frozen-lockfile --prefer-offline', {
    cwd: baseDir,
    stdio: 'inherit',
    shell: true,
  });
  if (install.status !== 0) {
    throw new Error(
      'Installing packages for "before" failed; see the pnpm output above. Fix that and run again, or run --after-only to capture without "before" images.',
    );
  }
}

/** Ports the system says are free, all different: each is held until every one is found. */
async function freePorts(count: number): Promise<number[]> {
  const servers = await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise<Server>((resolveServer, reject) => {
          const server = createServer();
          server.once('error', reject);
          server.listen(0, () => resolveServer(server));
        }),
    ),
  );
  const ports = servers.map((server) => {
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('No free port found.');
    return address.port;
  });
  await Promise.all(
    servers.map((server) => new Promise<void>((done) => server.close(() => done()))),
  );
  return ports;
}

async function choosePages(options: Options, commit: () => string): Promise<Selection> {
  if (Array.isArray(options.pages))
    return { pages: options.pages, reasons: ['Chosen with --pages.'] };
  if (options.pages === 'all') return { pages: [...PAGE_IDS], reasons: ['Every page.'] };

  const changed = changedFiles(commit());
  let graph;
  try {
    graph = await webModuleGraph(webDir, repoRoot);
  } catch (error) {
    const detail = error instanceof Error ? error.message.split('\n')[0] : String(error);
    return {
      pages: [...PAGE_IDS],
      reasons: [`The web app's module graph could not be built (${detail}): every page.`],
    };
  }
  return selectPages(changed, graph);
}

function previousRevisions(): Revisions {
  try {
    return revisionsOf(JSON.parse(readFileSync(manifestFile, 'utf8')));
  } catch {
    return { base: null, after: null };
  }
}

async function run(options: Options): Promise<number> {
  let baseCommit: string | undefined;
  const baseRef = options.base ?? defaultBase(hasRef('refs/remotes/origin/main'));
  const commit = () => (baseCommit ??= mergeBase(baseRef));

  const selection = await choosePages(options, commit);
  const shownReasons = selection.reasons.slice(0, 10);
  const more = selection.reasons.length - shownReasons.length;
  console.log(
    `Pages: ${selection.pages.length > 0 ? selection.pages.join(', ') : 'none'}\n` +
      shownReasons.map((reason) => `  ${reason}`).join('\n') +
      (more > 0 ? `\n  …and ${more} more` : ''),
  );

  await mkdir(outDir, { recursive: true });
  const revisions = previousRevisions();
  if (selection.pages.length === 0) {
    const manifest = buildManifest([], new Set(), revisions, selection.reasons, () => true);
    await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(join(outDir, COMMENT_FILE), buildComment(manifest));
    console.log('\nNothing to capture: no changed file can change how a page looks.');
    return 0;
  }

  const captureBefore = options.sides.includes('before');
  const stale = staleImages(await readdir(outDir), {
    pages: selection.pages,
    sides: options.sides,
    baseChanged: captureBefore && revisions.base?.commit !== commit(),
  });
  await Promise.all(stale.map((file) => rm(join(outDir, file), { force: true })));

  if (captureBefore) {
    prepareBase(commit());
    revisions.base = { ref: baseRef, commit: commit() };
  }

  // Own servers on free ports for each side: a running `pnpm dev` could be serving other code.
  const ports = await freePorts(4);
  const port = (index: number) => {
    const found = ports[index];
    if (found === undefined) throw new Error('No free port found.');
    return found;
  };
  const settings: RunSettings = { pages: selection.pages, sides: options.sides, outDir };
  if (captureBefore) {
    settings.before = { dir: baseDir, apiPort: port(0), webPort: port(1) };
  }
  if (options.sides.some((side) => side !== 'before')) {
    settings.after = { dir: repoRoot, apiPort: port(2), webPort: port(3) };
  }
  if (options.sides.includes('after')) {
    revisions.after = {
      commit: git(['rev-parse', 'HEAD']),
      uncommittedChanges: git(['status', '--porcelain']) !== '',
    };
  }

  const playwright = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
  const result = spawnSync(
    process.execPath,
    [playwright, 'test', '--config', 'playwright.screenshot.config.ts'],
    { cwd: webDir, stdio: 'inherit', env: { ...process.env, ...settingsToEnv(settings) } },
  );

  const existing = new Set(await readdir(outDir));
  const read = (file: string) =>
    existing.has(file) ? readFileSync(join(outDir, file)) : undefined;
  const sameImage = (a: string, b: string) => {
    const first = read(a);
    const second = read(b);
    return first !== undefined && second !== undefined && first.equals(second);
  };
  const manifest = buildManifest(
    selection.pages,
    existing,
    revisions,
    selection.reasons,
    sameImage,
  );
  await writeFile(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(outDir, COMMENT_FILE), buildComment(manifest));

  console.log(`\nScreenshots in ${outDir}:`);
  for (const page of manifest.pages) {
    const files = Object.values(page.files);
    let state = '';
    if (page.changed === true) state = ' (looks different)';
    else if (page.changed === false) state = ' (no visible change)';
    console.log(`  ${page.title}: ${files.length > 0 ? files.join(', ') : 'none'}${state}`);
  }

  const status = result.status ?? 1;
  if (status !== 0) {
    console.error(
      '\nSome pages could not be captured; see the Playwright output above.' +
        '\nIf Chromium is missing, run `pnpm test:e2e` once: it installs it.',
    );
    return status;
  }

  if (options.sides.includes('repeat')) {
    const differing = differingPages(selection.pages, read);
    if (differing.length > 0) {
      console.error(
        `\nTwo captures of the same code differ for: ${differing.map((id) => pageById(id).title).join(', ')}` +
          '\nCompare <page>.after.png with <page>.repeat.png to see what moved.',
      );
      return 1;
    }
    await Promise.all(
      selection.pages.map((page) => rm(join(outDir, fileName(page, 'repeat')), { force: true })),
    );
    console.log('\nEvery page was captured twice with identical images.');
  }
  return 0;
}

try {
  const options = parseOptions(process.argv.slice(2));
  if (options === 'help') {
    console.log(USAGE);
  } else {
    process.exitCode = await run(options);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  if (error instanceof UsageError) console.error(`\n${USAGE}`);
  process.exitCode = 1;
}
