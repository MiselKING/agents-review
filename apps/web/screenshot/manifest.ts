import { fileName, type Side } from './options.ts';
import { pageById, type PageId } from './pages.ts';

// `repeat` images only check the capture itself, so the manifest leaves them out.
const LISTED_SIDES = ['before', 'after'] as const;

export const COMMENT_FILE = 'comment.md';

export interface ManifestPage {
  id: PageId;
  title: string;
  /** File names in the screenshots folder, for the sides that were captured. */
  files: Partial<Record<(typeof LISTED_SIDES)[number], string>>;
  /** Whether the before and after images differ; null without both. */
  changed: boolean | null;
}

export interface Revisions {
  /** The commit "before" shows, or null when no "before" was captured. */
  base: { ref: string; commit: string } | null;
  /** The commit "after" shows, and whether the working tree had changes on top of it. */
  after: { commit: string; uncommittedChanges: boolean } | null;
}

export interface Manifest extends Revisions {
  /** Why these pages were captured. */
  reasons: string[];
  pages: ManifestPage[];
  /**
   * The PR comment body, and the files to pass to `gh pr comment --attach`, from the repo root.
   * Only pages that look different, or lack a before or after image, are in it.
   */
  comment: { file: string; attach: string[] };
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** The revisions of a manifest read back from disk; null for each one it lacks. */
export function revisionsOf(manifest: unknown): Revisions {
  const revisions: Revisions = { base: null, after: null };
  if (!isObject(manifest)) return revisions;
  if ('base' in manifest && isObject(manifest.base)) {
    const { base } = manifest;
    if ('ref' in base && 'commit' in base) {
      const { ref, commit } = base;
      if (typeof ref === 'string' && typeof commit === 'string') {
        revisions.base = { ref, commit };
      }
    }
  }
  if ('after' in manifest && isObject(manifest.after)) {
    const { after } = manifest;
    if ('commit' in after && 'uncommittedChanges' in after) {
      const { commit, uncommittedChanges } = after;
      if (typeof commit === 'string' && typeof uncommittedChanges === 'boolean') {
        revisions.after = { commit, uncommittedChanges };
      }
    }
  }
  return revisions;
}

/**
 * The images to delete before a run: the ones it captures again, and older images that would
 * otherwise be listed under a revision they weren't taken from. "Before" images from the same
 * base commit are kept, so `--before-only` and a later `--after-only` still pair up. An older
 * "after" image can't be told apart, since any uncommitted edit changes it.
 */
export function staleImages(
  existing: Iterable<string>,
  run: { pages: readonly PageId[]; sides: readonly Side[]; baseChanged: boolean },
): string[] {
  const stale = new Set(run.pages.flatMap((id) => run.sides.map((side) => fileName(id, side))));
  for (const file of existing) {
    const side = /\.(before|after|repeat)\.png$/.exec(file)?.[1];
    if (side === 'before' && run.sides.includes('before') && run.baseChanged) stale.add(file);
    if ((side === 'after' || side === 'repeat') && run.sides.includes('after')) stale.add(file);
  }
  return [...stale];
}

/** Pages worth showing in the PR comment: they look different, or lack a before or after image. */
export const shownPages = (manifest: Pick<Manifest, 'pages'>) =>
  manifest.pages.filter((page) => page.changed !== false && Object.keys(page.files).length > 0);

/**
 * Lists the screenshots of `pages` that exist, from the file names in the folder, and whether
 * each pair differs. `sameImage` compares two of the files byte for byte.
 */
export function buildManifest(
  pages: readonly PageId[],
  existing: ReadonlySet<string>,
  revisions: Revisions,
  reasons: string[],
  sameImage: (a: string, b: string) => boolean,
): Manifest {
  const listed = pages.map((id): ManifestPage => {
    const files: ManifestPage['files'] = {};
    for (const side of LISTED_SIDES) {
      const name = fileName(id, side);
      if (existing.has(name)) files[side] = name;
    }
    const changed = files.before && files.after ? !sameImage(files.before, files.after) : null;
    return { id, title: pageById(id).title, files, changed };
  });
  const attach = shownPages({ pages: listed }).flatMap((page) =>
    Object.values(page.files).map((file) => `screenshots/${file}`),
  );
  return {
    ...revisions,
    reasons,
    pages: listed,
    comment: { file: `screenshots/${COMMENT_FILE}`, attach },
  };
}

const short = (commit: string) => commit.slice(0, 7);

/**
 * The PR comment, with images referenced by their local paths: `gh pr comment --body-file
 * screenshots/comment.md --attach …` uploads them and rewrites each reference in place.
 */
export function buildComment(manifest: Manifest): string {
  const { base, after } = manifest;
  const lines = ['## Screenshots', ''];
  const sources = [
    base ? `Before: \`${base.ref}\` at ${short(base.commit)}.` : 'No before images.',
    after
      ? `After: ${short(after.commit)}${after.uncommittedChanges ? ' with uncommitted changes' : ''}.`
      : 'No after images.',
  ];
  lines.push(`${sources.join(' ')} 1280×800, taken with \`pnpm screenshot\`.`);

  const shown = shownPages(manifest);
  if (shown.length === 0) lines.push('', 'No page looks different.');
  for (const page of shown) {
    lines.push('', `### ${page.title}`);
    for (const side of LISTED_SIDES) {
      const label = side === 'before' ? 'Before' : 'After';
      const file = page.files[side];
      lines.push(
        '',
        file
          ? `**${label}**\n\n![${page.title}, ${side}](./${file})`
          : `**${label}**: not captured.`,
      );
    }
  }

  const unchanged = manifest.pages.filter((page) => page.changed === false);
  if (unchanged.length > 0) {
    lines.push('', `No visible change: ${unchanged.map((page) => page.title).join(', ')}.`);
  }
  return `${lines.join('\n')}\n`;
}

/** The pages whose `after` and `repeat` images aren't byte for byte the same, or are missing. */
export function differingPages(
  pages: readonly PageId[],
  read: (file: string) => Uint8Array | undefined,
): PageId[] {
  return pages.filter((id) => {
    const after = read(fileName(id, 'after'));
    const repeat = read(fileName(id, 'repeat'));
    return !after || !repeat || !Buffer.from(after).equals(repeat);
  });
}
