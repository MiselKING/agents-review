import { createServer } from 'node:http';

import { createDb } from '@agents-review/db';
import { loadEnv } from '@agents-review/shared/env';

import { envSchema } from './env.ts';
import { createApi } from './yoga.ts';

const env = loadEnv(envSchema);
const { db } = createDb(env.DATABASE_URL);
const yoga = createApi(db, { graphiql: env.API_GRAPHIQL });

// Yoga's Node listener catches handler errors itself and answers with a 500.
createServer(yoga.requestListener).listen(env.API_PORT, () => {
  console.log(`API ready at http://localhost:${env.API_PORT}${yoga.graphqlEndpoint}`);
});
