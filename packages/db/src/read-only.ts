import type { Db } from './client.ts';
import type { Tx } from './rollback.ts';

/** Postgres's error code for a write in a read-only transaction. */
export const READ_ONLY_VIOLATION = '25006';

/**
 * Runs `run` in a read-only transaction, so Postgres refuses any write in it. Repeatable read
 * gives every query in it the same snapshot, so a run and its batches can't disagree.
 */
export function inReadOnly<T>(db: Db, run: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(run, { accessMode: 'read only', isolationLevel: 'repeatable read' });
}
