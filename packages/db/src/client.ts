import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';
import { Pool, type PoolClient, type PoolConfig } from 'pg';

import * as schema from './schema.ts';

export { describeDatabaseUrl, findNonLocalDatabase } from './url.ts';

const drizzleOn = (client: Pool | PoolClient) => drizzle({ client, schema });

/** Creates a Drizzle client on a pg pool. Call `pool.end()` when done. */
export function createDb(
  connectionString: string,
  config: Omit<PoolConfig, 'connectionString'> = {},
) {
  const pool = new Pool({ ...config, connectionString });
  // Node ends the process on an error nobody listens for. pg can report one drop twice, and to the pool too.
  pool.on('connect', (client) => {
    client.once('error', (error: Error) =>
      console.error(`Database connection lost: ${error.message}`),
    );
    client.on('error', () => {});
  });
  pool.on('error', () => {});

  const db = drizzleOn(pool);
  // drizzle's own version loses the connection when BEGIN fails. Like pg's pool.query, discard it after any error.
  db.transaction = async (run, options) => {
    const client = await pool.connect();
    try {
      const result = await drizzleOn(client).transaction(run, options);
      client.release();
      return result;
    } catch (error) {
      client.release(true);
      throw error;
    }
  };
  return { db, pool };
}

/** Why a query failed, such as a dropped connection. drizzle's own message only repeats the query. */
export function failureReason(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const cause = error.cause instanceof Error ? error.cause : undefined;
  if (cause?.message) return cause.message;
  // When no address of the host answers, Node gives a code such as ECONNREFUSED and no message.
  const bare = cause ?? error;
  return bare.message === '' && 'code' in bare ? String(bare.code) : undefined;
}

export type Db = ReturnType<typeof createDb>['db'];

/** A database client or a transaction: query helpers take either. */
export type Queryable = PgDatabase<NodePgQueryResultHKT, typeof schema>;
