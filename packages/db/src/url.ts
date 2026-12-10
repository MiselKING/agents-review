/** `host:port/database` for logs. Never includes the user or password. */
export function describeDatabaseUrl(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  return `${url.hostname}:${url.port || '5432'}${url.pathname}`;
}

// `postgres` is the database service's name in CI and in the dev container.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', 'postgres']);

const ONLY_LOCAL =
  'This writes test data, so it only runs against a local database (localhost or the postgres service).';

/**
 * Error message when DATABASE_URL points anywhere but a local database, or undefined when it's
 * local. For tools that write test data, such as the e2e tests and `pnpm screenshot`. Checks the
 * host pg connects to: a `host` query parameter wins over the URL's host.
 */
export function findNonLocalDatabase(databaseUrl: string): string | undefined {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    // The URL parser's error holds the whole URL, password included, so it isn't passed on.
    return `DATABASE_URL isn't a URL this check can read. ${ONLY_LOCAL}`;
  }
  // pg reads other schemes differently: a socket: URL takes its host from the path.
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    return `DATABASE_URL must start with postgres:// or postgresql://. ${ONLY_LOCAL}`;
  }
  const hostParams = url.searchParams.getAll('host');
  // The URL parser reads the first one, but pg connects to the last one.
  if (hostParams.length > 1) return `DATABASE_URL has more than one host parameter. ${ONLY_LOCAL}`;

  const hostname = decodeURIComponent(url.hostname).replace(/^\[(.+)\]$/, '$1');
  const host = hostParams[0] || hostname;
  // pg would then take the host from elsewhere, such as PGHOST.
  if (!host) return `DATABASE_URL names no host. ${ONLY_LOCAL}`;
  // A path is a Unix socket, which is always on this machine.
  if (host.startsWith('/') || LOCAL_HOSTS.has(host.toLowerCase())) return undefined;
  return `DATABASE_URL points to ${host}. ${ONLY_LOCAL}`;
}

/**
 * Error message when the port in DATABASE_URL differs from POSTGRES_PORT (the port
 * Docker Compose publishes), or undefined when they match or POSTGRES_PORT isn't set.
 */
export function findPortMismatch(
  databaseUrl: string,
  postgresPort: number | undefined,
): string | undefined {
  if (postgresPort === undefined) return undefined;
  const urlPort = Number(new URL(databaseUrl).port || 5432);
  if (urlPort === postgresPort) return undefined;
  return `DATABASE_URL uses port ${urlPort} but POSTGRES_PORT is ${postgresPort}. Update one of them in .env so they match.`;
}
