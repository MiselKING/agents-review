import { once } from 'node:events';
import { connect, createServer, type Socket } from 'node:net';

import { loadEnv } from '@agents-review/shared/env';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDb, type Db, failureReason } from './client.ts';
import { dbSchema } from './env.ts';

const cleanups: (() => Promise<unknown>)[] = [];
const logged = vi.spyOn(console, 'error');
beforeEach(() => void logged.mockImplementation(() => {}));
afterEach(async () => {
  logged.mockReset();
  for (const cleanup of cleanups.splice(0)) await cleanup(); // oxlint-disable-line no-await-in-loop
});

/** How a connection drops: the network cuts it, or Postgres says why and then closes it, as in a restart. */
type Drop = 'cut' | 'closed by Postgres';

const REASON = Buffer.from(
  'SFATAL\0VFATAL\0C57P01\0Mterminating connection due to administrator command\0\0',
);
const LENGTH = Buffer.alloc(4);
LENGTH.writeInt32BE(REASON.length + 4);
const FATAL = Buffer.concat([Buffer.from('E'), LENGTH, REASON]);

const drop = (client: Socket, how: Drop) => {
  if (how === 'cut') client.destroy();
  else client.end(FATAL);
};

/** A pool of one connection, so one that is never given back blocks the next query, through a proxy that can drop it. */
async function setup(how: Drop) {
  const target = new URL(loadEnv(dbSchema).DATABASE_URL);
  const sockets = new Set<Socket>();
  let cutAt: string | undefined;
  const proxy = createServer((client) => {
    const server = connect(Number(target.port || 5432), target.hostname);
    sockets.add(client);
    client.on('error', () => {}).on('close', () => server.destroy());
    server.on('error', () => {}).on('close', () => client.destroy());
    server.on('data', (data) => {
      if (client.writable) client.write(data);
    });
    client.on('data', (data) => {
      if (cutAt !== undefined && data.includes(cutAt)) {
        cutAt = undefined;
        drop(client, how);
      } else {
        server.write(data);
      }
    });
  }).listen(0, '127.0.0.1');
  await once(proxy, 'listening');
  const address = proxy.address();
  if (typeof address !== 'object' || address === null) throw new Error('The proxy has no port.');

  const url = new URL(target);
  url.hostname = '127.0.0.1';
  url.port = String(address.port);
  const { db, pool } = createDb(url.href, { max: 1 });
  cleanups.push(
    () => pool.end(),
    async () => proxy.close(),
  );

  const { promise: ended, resolve } = Promise.withResolvers<void>();
  pool.on('connect', (client) => client.on('end', resolve));
  return {
    db,
    /** Cuts the connection when the client sends `text`. */
    cutWhenSent: (text: string) => {
      cutAt = text;
    },
    /** Cuts the connection and waits until the client has noticed. */
    cutNow: async () => {
      for (const socket of sockets) drop(socket, how);
      await ended;
    },
  };
}

type Connection = Awaited<ReturnType<typeof setup>>;
const query = (db: Pick<Db, 'execute'>) => db.execute(sql`select 42 as answer`);

// An error nobody listens for would end the process; Vitest fails the run on one.
describe.each<Drop>(['cut', 'closed by Postgres'])('a connection that is %s', (how) => {
  it('is logged and replaced when idle', async () => {
    const { db, cutNow } = await setup(how);
    await query(db);
    await cutNow();
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/^Database connection lost: /),
    );
    expect((await query(db)).rows).toEqual([{ answer: 42 }]);
  });

  const moments: [string, (connection: Connection) => Promise<unknown>][] = [
    [
      'while connecting',
      ({ db, cutWhenSent }) => {
        cutWhenSent('user\0');
        return query(db);
      },
    ],
    [
      'during a query',
      ({ db, cutWhenSent }) => {
        cutWhenSent('select 42');
        return query(db);
      },
    ],
    [
      'at the start of a transaction',
      ({ db, cutWhenSent }) => {
        cutWhenSent('begin');
        return db.transaction(query);
      },
    ],
    [
      'between two queries of a transaction',
      ({ db, cutNow }) =>
        db.transaction(async (tx) => {
          await query(tx);
          await cutNow();
          await query(tx);
        }),
    ],
    [
      'during a query of a transaction',
      ({ db, cutWhenSent }) => {
        cutWhenSent('select 42');
        return db.transaction(query);
      },
    ],
    [
      'at a savepoint',
      ({ db, cutWhenSent }) => {
        cutWhenSent('savepoint');
        return db.transaction((tx) => tx.transaction(query));
      },
    ],
    [
      'at commit',
      ({ db, cutWhenSent }) => {
        cutWhenSent('commit');
        return db.transaction(query);
      },
    ],
    [
      'at rollback',
      ({ db, cutWhenSent }) => {
        cutWhenSent('rollback');
        return db.transaction(() => Promise.reject(new Error('Rolled back on purpose.')));
      },
    ],
  ];

  // No separate log line here: the connection never opened, or Postgres told the failing call why.
  const toldByTheCall = new Set(
    how === 'cut'
      ? ['while connecting']
      : ['while connecting', 'during a query', 'at the start of a transaction', 'at rollback'],
  );

  it.each(moments)('%s fails that call, and the next one works', async (moment, run) => {
    const connection = await setup(how);
    const failing = run(connection);
    // Another caller, already waiting for the only connection, must get a new one.
    const waiting = query(connection.db);
    const error: unknown = await failing.catch((reason: unknown) => reason);
    expect(failureReason(error)).toMatch(/terminat|not queryable/);
    expect((await waiting).rows).toEqual([{ answer: 42 }]);
    expect(logged).toHaveBeenCalledTimes(toldByTheCall.has(moment) ? 0 : 1);
    expect((await query(connection.db)).rows).toEqual([{ answer: 42 }]);
  });
});
