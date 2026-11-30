import type { createDb } from '@agents-review/db';

import type { Fixture } from './pages.ts';

type Pool = ReturnType<typeof createDb>['pool'];

export const SCREENSHOT_PREFIX = '[screenshot] ';

const AUDIENCE_NAME = `${SCREENSHOT_PREFIX}Customers in Germany`;

// Fixed, so captures from different days show the same date.
const CREATED_AT = '2026-06-15T09:00:00Z';

const DEFINITION = {
  version: 1,
  match: 'all',
  conditions: [{ kind: 'attribute', field: 'country', operator: 'is', value: 'DEU' }],
};

/** Finished runs at fixed times: the worker leaves them alone and the page shows the same dates. */
const RUNS = [
  {
    status: 'succeeded',
    memberCount: 1240,
    syncedCount: 1240,
    failedCount: 0,
    error: null,
    startedAt: '2026-06-15T09:30:00Z',
    finishedAt: '2026-06-15T09:30:42Z',
  },
  {
    status: 'failed',
    memberCount: 1240,
    syncedCount: 800,
    failedCount: 440,
    error: 'The ad platform rejected 440 members after 3 retries.',
    startedAt: '2026-06-15T10:00:00Z',
    finishedAt: '2026-06-15T10:03:05Z',
  },
] as const;

const OF_FIXTURE = `audience_id in (select id from audiences where starts_with(name, $1))`;

/** Creates the screenshot audience and its runs. Call `removeFixture` first. */
export async function createFixture(pool: Pool): Promise<Fixture> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query<{ id: string }>(
      'insert into audiences (name, definition, created_at) values ($1, $2, $3) returning id',
      [AUDIENCE_NAME, JSON.stringify(DEFINITION), CREATED_AT],
    );
    const audienceId = rows[0]?.id;
    if (audienceId === undefined) throw new Error('The screenshot audience was not created.');
    // In this order: run history lists the newest id first.
    for (const run of RUNS) {
      // oxlint-disable-next-line no-await-in-loop
      await client.query(
        `insert into sync_runs
           (audience_id, status, member_count, synced_count, failed_count, error, started_at, finished_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          audienceId,
          run.status,
          run.memberCount,
          run.syncedCount,
          run.failedCount,
          run.error,
          run.startedAt,
          run.finishedAt,
        ],
      );
    }
    await client.query('commit');
    return { audienceId, audienceName: AUDIENCE_NAME };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

/** Removes every screenshot audience and its runs, also ones a crashed run left behind. */
export async function removeFixture(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query(`delete from sync_runs where ${OF_FIXTURE}`, [SCREENSHOT_PREFIX]);
    await client.query('delete from audiences where starts_with(name, $1)', [SCREENSHOT_PREFIX]);
    await client.query('commit');
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}
