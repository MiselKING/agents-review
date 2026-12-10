import { dbVars } from '@agents-review/db/env';
import { apiPortVars } from '@agents-review/shared/env';
import * as z from 'zod';

/** Everything the API reads from the environment. */
export const envSchema = z.object({
  ...dbVars,
  ...apiPortVars,
  API_GRAPHIQL: z.stringbool('must be true or false'),
});
