import { createDb } from '@agents-review/db';

import { createFixture, removeFixture } from './fixture.ts';

// Any fixed number: the key of the lock that lets one screenshot run use the database at a time.
const LOCK_KEY = 7_276_150_076;

/**
 * Creates the screenshot audience for every capture, and returns the teardown that removes it.
 * Holds a Postgres advisory lock until then, so a second run can't remove this run's audience.
 * Postgres drops the lock if the run crashes.
 */
export default async function globalSetup() {
  const { pool } = createDb();
  const lock = await pool.connect();
  const release = async () => {
    lock.release();
    await pool.end();
  };

  try {
    const { rows } = await lock.query<{ locked: boolean }>(
      'select pg_try_advisory_lock($1) as locked',
      [LOCK_KEY],
    );
    if (!rows[0]?.locked) {
      throw new Error(
        'Another `pnpm screenshot` run is using this database. Wait for it to finish, then run again.',
      );
    }
    // Leftovers of a run that crashed; no other run holds the lock.
    await removeFixture(pool);
    const fixture = await createFixture(pool);
    // Global setup hands data to the tests through env vars.
    process.env.SCREENSHOT_AUDIENCE_ID = fixture.audienceId;
    process.env.SCREENSHOT_AUDIENCE_NAME = fixture.audienceName;
  } catch (error) {
    await release();
    throw error;
  }

  return async () => {
    try {
      await removeFixture(pool);
      await lock.query('select pg_advisory_unlock($1)', [LOCK_KEY]);
    } finally {
      await release();
    }
  };
}
