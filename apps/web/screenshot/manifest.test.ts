import { describe, expect, it } from 'vitest';

import {
  buildComment,
  buildManifest,
  differingPages,
  revisionsOf,
  staleImages,
} from './manifest.ts';

const revisions = {
  base: { ref: 'main', commit: 'abc1234def' },
  after: { commit: '9876543fed', uncommittedChanges: false },
};
const reasons = ['apps/web/src/runs/format.ts: used by run-history.'];

// Only run history's before and after images are the same.
const files = new Set([
  'members.before.png',
  'members.after.png',
  'members.repeat.png',
  'run-history.before.png',
  'run-history.after.png',
  'audience-list.after.png',
]);
const sameImage = (a: string) => a.startsWith('run-history');

describe('buildManifest', () => {
  it('lists the images that exist, whether each pair differs, and what to attach', () => {
    expect(
      buildManifest(
        ['members', 'run-history', 'audience-list'],
        files,
        revisions,
        reasons,
        sameImage,
      ),
    ).toEqual({
      ...revisions,
      reasons,
      pages: [
        {
          id: 'members',
          title: 'Audience members',
          files: { before: 'members.before.png', after: 'members.after.png' },
          changed: true,
        },
        {
          id: 'run-history',
          title: 'Run history',
          files: { before: 'run-history.before.png', after: 'run-history.after.png' },
          changed: false,
        },
        {
          id: 'audience-list',
          title: 'Audience list',
          files: { after: 'audience-list.after.png' },
          changed: null,
        },
      ],
      comment: {
        file: 'screenshots/comment.md',
        attach: [
          'screenshots/members.before.png',
          'screenshots/members.after.png',
          'screenshots/audience-list.after.png',
        ],
      },
    });
  });
});

describe('revisionsOf', () => {
  it('reads the revisions of a manifest', () => {
    expect(revisionsOf({ ...revisions, pages: [] })).toEqual(revisions);
  });

  it.each([
    null,
    'text',
    {},
    { base: null, after: null },
    { base: { ref: 'main' }, after: { commit: 'a' } },
    { base: { ref: 1, commit: 'a' }, after: { commit: 'a', uncommittedChanges: 'no' } },
  ])('is null for each revision %j lacks', (manifest) => {
    expect(revisionsOf(manifest)).toEqual({ base: null, after: null });
  });
});

describe('buildComment', () => {
  it('shows the pages that look different, with each image referenced by its local path', () => {
    const manifest = buildManifest(
      ['members', 'run-history', 'audience-list'],
      files,
      { ...revisions, after: { commit: '9876543fed', uncommittedChanges: true } },
      reasons,
      sameImage,
    );
    expect(buildComment(manifest)).toBe(`## Screenshots

Before: \`main\` at abc1234. After: 9876543 with uncommitted changes. 1280×800, taken with \`pnpm screenshot\`.

### Audience members

**Before**

![Audience members, before](./members.before.png)

**After**

![Audience members, after](./members.after.png)

### Audience list

**Before**: not captured.

**After**

![Audience list, after](./audience-list.after.png)

No visible change: Run history.
`);
  });

  it('says so when no page looks different', () => {
    const manifest = buildManifest(['run-history'], files, revisions, reasons, sameImage);
    expect(buildComment(manifest)).toContain('No page looks different.');
    expect(manifest.comment.attach).toEqual([]);
  });
});

const image = (bytes: number[]) => Uint8Array.from(bytes);

const sorted = (names: string[]) => names.toSorted();

describe('staleImages', () => {
  const folder = [
    'members.before.png',
    'members.after.png',
    'run-history.before.png',
    'run-history.after.png',
    'audience-list.repeat.png',
    'manifest.json',
    'comment.md',
  ];

  it('keeps other pages\' "before" images from the same base commit', () => {
    expect(
      sorted(staleImages(folder, { pages: ['members'], sides: ['before'], baseChanged: false })),
    ).toEqual(['members.before.png']);
  });

  it('drops every "before" image when the base commit changed', () => {
    expect(
      sorted(staleImages(folder, { pages: ['members'], sides: ['before'], baseChanged: true })),
    ).toEqual(['members.before.png', 'run-history.before.png']);
  });

  it('drops every older "after" and "repeat" image when capturing "after"', () => {
    expect(
      sorted(staleImages(folder, { pages: ['members'], sides: ['after'], baseChanged: false })),
    ).toEqual(['audience-list.repeat.png', 'members.after.png', 'run-history.after.png']);
  });

  it('keeps "before" images for a later --after-only run, and never touches other files', () => {
    const stale = staleImages(folder, {
      pages: ['members', 'run-history'],
      sides: ['after'],
      baseChanged: true,
    });
    expect(stale.filter((file) => file.endsWith('.before.png'))).toEqual([]);
    expect(stale).not.toContain('manifest.json');
    expect(stale).not.toContain('comment.md');
  });
});

describe('differingPages', () => {
  it('lists pages whose two captures differ or are missing', () => {
    const images: Record<string, Uint8Array> = {
      'members.after.png': image([1, 2, 3]),
      'members.repeat.png': image([1, 2, 3]),
      'run-history.after.png': image([1, 2, 3]),
      'run-history.repeat.png': image([1, 2, 4]),
      'audience-list.after.png': image([1]),
    };
    expect(
      differingPages(['members', 'run-history', 'audience-list'], (file) => images[file]),
    ).toEqual(['run-history', 'audience-list']);
  });
});
