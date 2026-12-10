import { loadEnv } from '@agents-review/shared/env';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';

import { createDb } from './client.ts';
import { dbSchema } from './env.ts';
import { inReadOnly, READ_ONLY_VIOLATION } from './read-only.ts';
import { audiences } from './schema.ts';

const { db, pool } = createDb(loadEnv(dbSchema).DATABASE_URL);
afterAll(() => pool.end());

/** The Postgres error code of `error` or of the error it wraps. */
function codeOf(error: unknown): unknown {
  let current = error;
  while (typeof current === 'object' && current !== null) {
    if ('code' in current && typeof current.code === 'string') return current.code;
    current = 'cause' in current ? current.cause : undefined;
  }
  return undefined;
}

describe('inReadOnly', () => {
  it('reads, and Postgres refuses a write', async () => {
    expect(await inReadOnly(db, (tx) => tx.$count(audiences))).toBeGreaterThanOrEqual(0);

    const write = inReadOnly(db, (tx) =>
      tx.insert(audiences).values({
        name: 'Read-only test',
        definition: { version: 1, match: 'all', conditions: [] },
      }),
    );
    expect(codeOf(await write.catch((error: unknown) => error))).toBe(READ_ONLY_VIOLATION);
  });

  it('sees one snapshot, so a row committed between two queries stays out', async () => {
    let added: number | undefined;
    try {
      const counts = await inReadOnly(db, async (tx) => {
        const first = await tx.$count(audiences);
        // Another pool connection, committed at once.
        const [row] = await db
          .insert(audiences)
          .values({
            name: 'Read-only snapshot test',
            definition: { version: 1, match: 'all', conditions: [] },
          })
          .returning({ id: audiences.id });
        added = row?.id;
        return [first, await tx.$count(audiences)];
      });
      expect(added).toBeDefined();
      expect(counts[1]).toBe(counts[0]);
    } finally {
      if (added !== undefined) await db.delete(audiences).where(eq(audiences.id, added));
    }
  });
});
