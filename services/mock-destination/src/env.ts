import { port } from '@agents-review/shared/env';
import * as z from 'zod';

const RATE_RULE = 'must be a number from 0 to 1';
const LIMIT_RULE = 'must be a whole number from 0 to 100000';

/** Everything the mock ad platform reads from the environment. */
export const envSchema = z.object({
  MOCK_DESTINATION_PORT: port,
  // Share of POST requests that fail with a 500.
  MOCK_DESTINATION_FAILURE_RATE: z.coerce.number(RATE_RULE).min(0, RATE_RULE).max(1, RATE_RULE),
  // Requests allowed per second across all callers; 0 means no limit.
  MOCK_DESTINATION_RATE_LIMIT_PER_SECOND: z.coerce
    .number(LIMIT_RULE)
    .int(LIMIT_RULE)
    .min(0, LIMIT_RULE)
    .max(100_000, LIMIT_RULE),
});
