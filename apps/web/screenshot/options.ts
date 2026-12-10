import { parseArgs } from 'node:util';

import { port } from '@agents-review/shared/env';

import { isPageId, PAGE_IDS, type PageId } from './pages.ts';

/** `before` is the base commit, `after` the working tree, `repeat` the working tree again. */
export const SIDES = ['before', 'after', 'repeat'] as const;
export type Side = (typeof SIDES)[number];

export const isSide = (side: string): side is Side => SIDES.some((known) => known === side);

export const USAGE = `Usage: pnpm screenshot [options]

Captures the pages your change can affect as PNGs in screenshots/ at the repo root:
<page>.before.png from the base commit and <page>.after.png from the working tree.

Options:
  --pages <ids>    Capture these pages (comma-separated): ${PAGE_IDS.join(', ')}
  --all            Capture every page
  --base <ref>     Branch or commit to compare with; "before" is its merge base with HEAD
                   (default: origin/main, or main without it; run \`git fetch\` for the newest)
  --before-only    Capture only "before" (every page, unless --pages), for example before you edit
  --after-only     Capture only "after", for example after a fix
  --repeat         Capture the working tree twice and fail if any page differs
  --help           Show this help

Every page shows an audience named "[screenshot] Customers in Germany" while it runs. Before and
after a run, it deletes every audience whose name starts with "[screenshot] ".`;

export class UsageError extends Error {}

export interface Options {
  /** The pages to capture, or `all`, or `affected` to work them out from the changed files. */
  pages: PageId[] | 'all' | 'affected';
  /** The ref given with --base, or null for the default. */
  base: string | null;
  sides: Side[];
}

/**
 * `origin/main` when it exists, else `main`. A local `main` that hasn't been pulled lags behind,
 * and "before" would then show older code.
 */
export const defaultBase = (hasOriginMain: boolean) => (hasOriginMain ? 'origin/main' : 'main');

export function parseOptions(args: string[]): Options | 'help' {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      strict: true,
      allowPositionals: false,
      options: {
        pages: { type: 'string' },
        all: { type: 'boolean', default: false },
        base: { type: 'string' },
        'before-only': { type: 'boolean', default: false },
        'after-only': { type: 'boolean', default: false },
        repeat: { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    }));
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
  if (values.help) return 'help';

  const modes = [values['before-only'], values['after-only'], values.repeat].filter(Boolean);
  if (modes.length > 1) {
    throw new UsageError('Use only one of --before-only, --after-only and --repeat.');
  }
  if (values.all && values.pages !== undefined) {
    throw new UsageError('Use --pages or --all, not both.');
  }
  // A ref that starts with "-" would reach git as an option.
  if (values.base !== undefined && (values.base === '' || values.base.startsWith('-'))) {
    throw new UsageError(`--base needs a branch or commit, got "${values.base}".`);
  }

  let sides: Side[] = ['before', 'after'];
  if (values['before-only']) sides = ['before'];
  else if (values['after-only']) sides = ['after'];
  else if (values.repeat) sides = ['after', 'repeat'];

  let pages: Options['pages'] = 'affected';
  if (values.pages !== undefined) pages = parsePageIds(values.pages);
  // Before an edit there are no changes to work from, and --repeat checks the capture itself.
  else if (values.all || values['before-only'] || values.repeat) pages = 'all';

  return { pages, base: values.base ?? null, sides };
}

export function parsePageIds(list: string): PageId[] {
  const ids = list
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (ids.length === 0) throw new UsageError('--pages needs at least one page id.');
  const unknown = ids.filter((id) => !isPageId(id));
  if (unknown.length > 0) {
    throw new UsageError(`Unknown page id: ${unknown.join(', ')}. Known: ${PAGE_IDS.join(', ')}.`);
  }
  return [...new Set(ids.filter(isPageId))];
}

export const fileName = (page: PageId, side: Side) => `${page}.${side}.png`;

/** A checkout whose API and web app run on their own ports. */
export interface Servers {
  /** The repo root of the checkout. */
  dir: string;
  apiPort: number;
  webPort: number;
}

/** What the CLI hands the Playwright config and the capture spec, through env vars. */
export interface RunSettings {
  pages: PageId[];
  sides: Side[];
  outDir: string;
  /** The base commit's checkout; with the `before` side. */
  before?: Servers;
  /** The working tree; with the `after` and `repeat` sides. */
  after?: Servers;
}

const serversToEnv = (prefix: string, servers: Servers | undefined) =>
  servers
    ? {
        [`${prefix}_DIR`]: servers.dir,
        [`${prefix}_API_PORT`]: String(servers.apiPort),
        [`${prefix}_WEB_PORT`]: String(servers.webPort),
      }
    : {};

export function settingsToEnv(settings: RunSettings): Record<string, string> {
  return {
    SCREENSHOT_PAGES: settings.pages.join(','),
    SCREENSHOT_SIDES: settings.sides.join(','),
    SCREENSHOT_OUT_DIR: settings.outDir,
    ...serversToEnv('SCREENSHOT_BEFORE', settings.before),
    ...serversToEnv('SCREENSHOT_AFTER', settings.after),
  };
}

export function settingsFromEnv(env: Record<string, string | undefined>): RunSettings {
  const required = (name: string) => {
    const value = env[name];
    if (!value)
      throw new Error(`${name} is not set. Run the screenshots with \`pnpm screenshot\`.`);
    return value;
  };
  const requiredPort = (name: string) => {
    const result = port.safeParse(required(name));
    if (!result.success) throw new Error(`${name} must be a port number from 1 to 65535.`);
    return result.data;
  };
  const servers = (prefix: string): Servers => ({
    dir: required(`${prefix}_DIR`),
    apiPort: requiredPort(`${prefix}_API_PORT`),
    webPort: requiredPort(`${prefix}_WEB_PORT`),
  });

  const names = required('SCREENSHOT_SIDES').split(',');
  const unknownSide = names.find((side) => !isSide(side));
  if (unknownSide !== undefined)
    throw new Error(`Unknown side in SCREENSHOT_SIDES: ${unknownSide}`);
  const sides = names.filter(isSide);

  return {
    pages: parsePageIds(required('SCREENSHOT_PAGES')),
    sides,
    outDir: required('SCREENSHOT_OUT_DIR'),
    before: sides.includes('before') ? servers('SCREENSHOT_BEFORE') : undefined,
    after: sides.some((side) => side !== 'before') ? servers('SCREENSHOT_AFTER') : undefined,
  };
}
