// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import globalSetup from './global-setup.ts';

const lock = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events');
  return Object.assign(new EventEmitter(), {
    query: () => Promise.resolve({ rows: [{ locked: true }] }),
    release: () => {},
  });
});
vi.mock('@agents-review/db', () => ({
  createDb: () => ({
    pool: { connect: () => Promise.resolve(lock), end: () => Promise.resolve() },
  }),
}));
vi.mock('./fixture.ts', () => ({
  createFixture: () => Promise.resolve({ audienceId: '1', audienceName: 'Test' }),
  removeFixture: () => Promise.resolve(),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

it('ends the run when the connection that holds the lock drops', async () => {
  vi.stubEnv('DATABASE_URL', 'postgres://user:pass@localhost:5432/db');
  // globalSetup sets these; stubbed, so they are restored afterwards.
  vi.stubEnv('SCREENSHOT_AUDIENCE_ID', '');
  vi.stubEnv('SCREENSHOT_AUDIENCE_NAME', '');
  // createDb listens too, so without a listener of its own the run would carry on without the lock.
  lock.on('error', () => {});

  await globalSetup();

  expect(() => lock.emit('error', new Error('Connection lost'))).toThrow('Connection lost');
});
