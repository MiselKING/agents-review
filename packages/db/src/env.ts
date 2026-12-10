import { port } from '@agents-review/shared/env';
import * as z from 'zod';

/** For every program that connects to the database. */
export const dbVars = {
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    hostname: /./,
    error: 'must look like postgres://user:password@host:5432/database',
  }),
};

/** For scripts and tests that need only the database. */
export const dbSchema = z.object(dbVars);

/** For `pnpm db:migrate`: POSTGRES_PORT is the port Docker Compose publishes Postgres on. */
export const migrateSchema = z.object({ ...dbVars, POSTGRES_PORT: port.optional() });
