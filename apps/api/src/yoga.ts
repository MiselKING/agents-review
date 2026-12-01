import type { Queryable } from '@agents-review/db';
import { typeDefs } from '@agents-review/shared/schema';
import { useCSRFPrevention } from '@graphql-yoga/plugin-csrf-prevention';
import { createSchema, createYoga } from 'graphql-yoga';

import type { ApiContext } from './context.ts';
import { resolvers } from './resolvers.ts';

const schema = createSchema<ApiContext>({ typeDefs, resolvers });

/** The GraphQL server. Errors other than GraphQLError reach clients as "Unexpected error." */
export function createApi(db: Queryable, { now = () => new Date() }: { now?: () => Date } = {}) {
  return createYoga({
    schema,
    context: () => ({ db, now: now() }),
    // The web app reaches the API through its own origin (the Vite proxy), so no other origin needs CORS.
    cors: false,
    // Refuses operations a page on another site could send without a CORS preflight, such as form posts.
    plugins: [useCSRFPrevention()],
  });
}
