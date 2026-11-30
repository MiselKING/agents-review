import { describe, expect, it } from 'vitest';

import {
  defaultBase,
  parseOptions,
  settingsFromEnv,
  settingsToEnv,
  UsageError,
} from './options.ts';

describe('defaultBase', () => {
  it('is origin/main when it exists, so an unpulled local main is never the base', () => {
    expect(defaultBase(true)).toBe('origin/main');
  });

  it('falls back to main without a remote', () => {
    expect(defaultBase(false)).toBe('main');
  });
});

describe('parseOptions', () => {
  it('works out the pages, and captures before and after against the default base, by default', () => {
    expect(parseOptions([])).toEqual({
      pages: 'affected',
      base: null,
      sides: ['before', 'after'],
    });
  });

  it('takes a list of page ids, trimmed and without repeats', () => {
    expect(parseOptions(['--pages', 'members, run-history,members'])).toMatchObject({
      pages: ['members', 'run-history'],
    });
  });

  it.each([
    [['--all'], 'all', ['before', 'after']],
    [['--before-only'], 'all', ['before']],
    [['--after-only'], 'affected', ['after']],
    [['--repeat'], 'all', ['after', 'repeat']],
    [['--before-only', '--pages', 'members'], ['members'], ['before']],
    [['--repeat', '--pages', 'members'], ['members'], ['after', 'repeat']],
  ])('%j captures %j on %j', (args, pages, sides) => {
    expect(parseOptions(args)).toMatchObject({ pages, sides });
  });

  it('takes another base', () => {
    expect(parseOptions(['--base', 'release/2'])).toMatchObject({ base: 'release/2' });
  });

  it('returns help for --help', () => {
    expect(parseOptions(['--help'])).toBe('help');
  });

  it.each([
    [['--pages', 'members,settings'], /Unknown page id: settings/],
    [['--pages', ' , '], /at least one page id/],
    [['--pages', 'members', '--all'], /--pages or --all/],
    [['--before-only', '--repeat'], /only one of/],
    [['--base=--upload-pack=evil'], /needs a branch or commit/],
    [['--base='], /needs a branch or commit/],
    [['--colour'], /--colour/],
    [['members'], /positional/],
  ])('rejects %j', (args, message) => {
    expect(() => parseOptions(args)).toThrow(UsageError);
    expect(() => parseOptions(args)).toThrow(message);
  });
});

describe('settingsToEnv and settingsFromEnv', () => {
  it('hand the settings on unchanged', () => {
    const settings = {
      pages: ['audience-list' as const, 'members' as const],
      sides: ['before' as const, 'after' as const],
      outDir: '/repo/screenshots',
      before: { dir: '/repo/.screenshot-base', apiPort: 41_001, webPort: 41_002 },
      after: { dir: '/repo', apiPort: 41_003, webPort: 41_004 },
    };
    expect(settingsFromEnv(settingsToEnv(settings))).toEqual(settings);
  });

  it('needs only the servers of the sides it captures', () => {
    const settings = {
      pages: ['members' as const],
      sides: ['after' as const, 'repeat' as const],
      outDir: '/repo/screenshots',
      after: { dir: '/repo', apiPort: 41_003, webPort: 41_004 },
    };
    expect(settingsFromEnv(settingsToEnv(settings))).toEqual({ ...settings, before: undefined });
  });

  it('says to use the command when a variable is missing', () => {
    expect(() => settingsFromEnv({})).toThrow(/pnpm screenshot/);
  });

  it('rejects an unknown side', () => {
    expect(() =>
      settingsFromEnv({
        SCREENSHOT_SIDES: 'after,sideways',
        SCREENSHOT_PAGES: 'members',
        SCREENSHOT_OUT_DIR: '/repo/screenshots',
      }),
    ).toThrow(/sideways/);
  });

  it('rejects a port that is not a port', () => {
    expect(() =>
      settingsFromEnv({
        SCREENSHOT_SIDES: 'after',
        SCREENSHOT_PAGES: 'members',
        SCREENSHOT_OUT_DIR: '/repo/screenshots',
        SCREENSHOT_AFTER_DIR: '/repo',
        SCREENSHOT_AFTER_API_PORT: '70000',
        SCREENSHOT_AFTER_WEB_PORT: '41004',
      }),
    ).toThrow(/SCREENSHOT_AFTER_API_PORT/);
  });
});
