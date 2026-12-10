import { loadEnv } from '@agents-review/shared/env';

import { createApp } from './app.ts';
import { envSchema } from './env.ts';

const env = loadEnv(envSchema);

const failureRate = env.MOCK_DESTINATION_FAILURE_RATE;
const rateLimitPerSecond = env.MOCK_DESTINATION_RATE_LIMIT_PER_SECOND;
createApp({ failureRate, rateLimitPerSecond }).listen(env.MOCK_DESTINATION_PORT, () => {
  console.log(
    `Mock destination ready at http://localhost:${env.MOCK_DESTINATION_PORT} (failure rate ${failureRate}, ` +
      `rate limit ${rateLimitPerSecond || 'none'} per second)`,
  );
});
