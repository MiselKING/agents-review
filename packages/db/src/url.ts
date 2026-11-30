/** `host:port/database` for logs. Never includes the user or password. */
export function describeDatabaseUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  return `${url.hostname}:${url.port || '5432'}${url.pathname}`;
}

// `postgres` is the database service's name in CI and in the dev container.
const LOCAL_HOSTS = new Set(['', 'localhost', '127.0.0.1', '[::1]', 'postgres']);

/**
 * Error message when DATABASE_URL points anywhere but a local database, or undefined when it's
 * local. For tools that write test data, such as the e2e tests and `pnpm screenshot`.
 */
export function findNonLocalDatabase(databaseUrl: string): string | undefined {
  const { hostname } = new URL(databaseUrl);
  if (LOCAL_HOSTS.has(hostname.toLowerCase())) return undefined;
  return `DATABASE_URL points to ${hostname}. This writes test data, so it only runs against a local database (localhost or the postgres service).`;
}

/**
 * Error message when the port in DATABASE_URL differs from POSTGRES_PORT (the port
 * Docker Compose publishes), or undefined when they match or POSTGRES_PORT isn't set.
 */
export function findPortMismatch(
  databaseUrl: string,
  postgresPort: string | undefined,
): string | undefined {
  if (postgresPort === undefined || postgresPort === '') return undefined;
  const urlPort = new URL(databaseUrl).port || '5432';
  if (urlPort === postgresPort) return undefined;
  return `DATABASE_URL uses port ${urlPort} but POSTGRES_PORT is ${postgresPort}. Update one of them in .env so they match.`;
}
