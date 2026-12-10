import { createDb } from '@agents-review/db';
import { dbSchema } from '@agents-review/db/env';
import { inRollback, type Tx } from '@agents-review/db/rollback';
import { audiences, syncBatches, syncRuns } from '@agents-review/db/schema';
import { loadEnv } from '@agents-review/shared/env';
import { afterAll, describe, expect, it } from 'vitest';

import { getSyncRun } from './sync-run.ts';

const { db, pool } = createDb(loadEnv(dbSchema).DATABASE_URL);
afterAll(() => pool.end());

async function audienceWithRun(tx: Tx, name: string) {
  const [audience] = await tx
    .insert(audiences)
    .values({ name, definition: { version: 1, match: 'all', conditions: [] } })
    .returning();
  if (!audience) throw new Error('No audience.');
  const createdAt = new Date(Date.UTC(2000, 0, 1));
  const [run] = await tx
    .insert(syncRuns)
    .values({
      audienceId: audience.id,
      status: 'failed',
      memberCount: 3,
      syncedCount: 2,
      failedCount: 1,
      error: '1 of 2 batches failed. First error: HTTP 500',
      createdAt,
      startedAt: createdAt,
      finishedAt: createdAt,
    })
    .returning();
  if (!run) throw new Error('No run.');
  return { audience, run };
}

const json = (text: string): unknown => JSON.parse(text);

function idOf(text: string): number {
  const value = json(text);
  if (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'number'
  ) {
    return value.id;
  }
  throw new Error(`No run id in: ${text}`);
}

describe('getSyncRun', () => {
  it('returns a run by id with its audience and batches', () =>
    inRollback(db, async (tx) => {
      const { audience, run } = await audienceWithRun(tx, 'MCP test by id');
      await tx.insert(syncBatches).values([
        { runId: run.id, batchIndex: 0, customerIds: [1, 2], status: 'sent', attempts: 1 },
        {
          runId: run.id,
          batchIndex: 1,
          customerIds: [3],
          status: 'failed',
          attempts: 3,
          lastError: 'HTTP 500',
        },
      ]);

      const result = await getSyncRun(tx, { runId: run.id });
      expect(result.isError).toBeUndefined();
      expect(json(result.text)).toMatchObject({
        id: run.id,
        status: 'failed',
        audience: { id: audience.id, name: 'MCP test by id', archivedAt: null },
        memberCount: 3,
        syncedCount: 2,
        failedCount: 1,
        error: '1 of 2 batches failed. First error: HTTP 500',
        createdAt: '2000-01-01T00:00:00.000Z',
        heartbeatAt: null,
        batches: [
          { batchIndex: 0, status: 'sent', attempts: 1, lastError: null, memberCount: 2 },
          { batchIndex: 1, status: 'failed', attempts: 3, lastError: 'HTTP 500', memberCount: 1 },
        ],
      });
    }));

  it('returns the latest run, or the latest of one audience', () =>
    inRollback(db, async (tx) => {
      const first = await audienceWithRun(tx, 'MCP test first');
      const second = await audienceWithRun(tx, 'MCP test second');

      // At least ours: a run another session commits meanwhile is newer still.
      expect(idOf((await getSyncRun(tx, {})).text)).toBeGreaterThanOrEqual(second.run.id);
      expect(json((await getSyncRun(tx, { audienceId: first.audience.id })).text)).toMatchObject({
        id: first.run.id,
        batches: [],
      });
    }));

  it('says when there is no such run', () =>
    inRollback(db, async (tx) => {
      expect(await getSyncRun(tx, { runId: -1 })).toEqual({ text: "Sync run -1 doesn't exist." });
      expect(await getSyncRun(tx, { audienceId: -1 })).toEqual({
        text: 'Audience -1 has no sync runs.',
      });
    }));

  it('refuses runId and audienceId together', () =>
    inRollback(db, async (tx) => {
      expect(await getSyncRun(tx, { runId: 1, audienceId: 1 })).toEqual({
        text: 'Pass runId or audienceId, not both.',
        isError: true,
      });
    }));
});
