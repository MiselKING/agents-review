import { describeDatabaseUrl, type Db, type Queryable } from '@agents-review/db';
import { inReadOnly } from '@agents-review/db/read-only';
import { findLatestSyncRun, findSyncRun, listSyncRunBatches } from '@agents-review/db/sync-runs';

import { problem, type ToolText } from './result.ts';

export type SyncRunLookup = { runId?: number; audienceId?: number };

/** A run with its audience and batches as JSON text, or why there is none. */
export async function getSyncRun(db: Queryable, lookup: SyncRunLookup): Promise<ToolText> {
  if (lookup.runId !== undefined && lookup.audienceId !== undefined) {
    return problem('Pass runId or audienceId, not both.');
  }
  const run =
    lookup.runId === undefined
      ? await findLatestSyncRun(db, { audienceId: lookup.audienceId })
      : await findSyncRun(db, lookup.runId);
  if (!run) {
    if (lookup.runId !== undefined) return { text: `Sync run ${lookup.runId} doesn't exist.` };
    if (lookup.audienceId !== undefined) {
      return { text: `Audience ${lookup.audienceId} has no sync runs.` };
    }
    return { text: 'There are no sync runs yet.' };
  }
  const batches = await listSyncRunBatches(db, run.id);
  const view = {
    id: run.id,
    status: run.status,
    audience: { id: run.audience.id, name: run.audience.name, archivedAt: run.audience.archivedAt },
    memberCount: run.memberCount,
    syncedCount: run.syncedCount,
    failedCount: run.failedCount,
    error: run.error,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    heartbeatAt: run.heartbeatAt,
    batches,
  };
  return { text: JSON.stringify(view, null, 2) };
}

const UNREACHABLE = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET']);

/** Whether `error`, or an error it wraps, means the database can't be reached. */
export function isUnreachable(error: unknown): boolean {
  const seen = new Set<unknown>();
  const pending: unknown[] = [error];
  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current !== 'object' || current === null || seen.has(current)) continue;
    seen.add(current);
    if ('code' in current && typeof current.code === 'string' && UNREACHABLE.has(current.code)) {
      return true;
    }
    if (current instanceof Error && /connection timeout/i.test(current.message)) return true;
    if ('cause' in current) pending.push(current.cause);
    if (current instanceof AggregateError) pending.push(...(current.errors as unknown[]));
  }
  return false;
}

/** `getSyncRun` in a read-only transaction; an unreachable database becomes a message. */
export async function readSyncRun(
  db: Db,
  databaseUrl: string,
  lookup: SyncRunLookup,
): Promise<ToolText> {
  try {
    return await inReadOnly(db, (tx) => getSyncRun(tx, lookup));
  } catch (error) {
    if (!isUnreachable(error)) throw error;
    return problem(
      `Can't reach the database at ${describeDatabaseUrl(databaseUrl)}. Is Postgres running (docker compose up -d)?`,
    );
  }
}
