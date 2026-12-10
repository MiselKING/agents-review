import { dbVars } from '@agents-review/db/env';
import * as z from 'zod';

/** Everything the worker reads from the environment. */
export const envSchema = z.object({
  ...dbVars,
  // Base URL of the ad platform, like http://localhost:4100.
  SYNC_DESTINATION_URL: z.url({ protocol: /^https?$/, error: 'must be an http or https URL' }),
});
