import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { createDb, type Db } from '@agents-review/db';
import { loadEnv } from '@agents-review/shared/env';
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';

import { getFailedCiLog, parseRemote, type Repo } from './ci-log.ts';
import { envSchema } from './env.ts';
import { problem, type ToolText } from './result.ts';
import { readSyncRun } from './sync-run.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
// Real environment variables win over .env, as in the other packages.
const envFile = `${repoRoot}.env`;
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = loadEnv(envSchema);

let database: { db: Db; url: string } | undefined;

/** Connects on first use, so the CI tool works without Postgres. Every transaction is read-only. */
function connect(): { db: Db; url: string } | undefined {
  const url = env.DATABASE_URL;
  if (!url) return undefined;
  database ??= {
    db: createDb(url, {
      options: '-c default_transaction_read_only=on',
      connectionTimeoutMillis: 3000,
      allowExitOnIdle: true,
    }).db,
    url,
  };
  return database;
}

let repo: Promise<Repo> | undefined;

function gitHubRepo(): Promise<Repo> {
  repo ??= promisify(execFile)('git', ['remote', 'get-url', 'origin'], { cwd: repoRoot }).then(
    ({ stdout }) => {
      const parsed = parseRemote(stdout);
      if (!parsed) throw new Error(`The git remote "${stdout.trim()}" is not a GitHub repository.`);
      return parsed;
    },
  );
  return repo;
}

const reply = ({ text, isError }: ToolText): CallToolResult => ({
  content: [{ type: 'text', text }],
  ...(isError ? { isError } : {}),
});

const id = z.number().int().positive();

function createServer(): McpServer {
  const server = new McpServer({ name: 'mcp-dev', version: '0.0.0' });

  server.registerTool(
    'get_sync_run',
    {
      title: 'Get a sync run',
      description:
        'A sync run with its audience, status, counts, error, timestamps and batches (index, status, attempts, last error, next attempt, idempotency key, member count). With runId, that run; otherwise the latest run, or the latest for audienceId. Reads the local dev database; never writes.',
      inputSchema: z.object({
        runId: id.optional().describe('The sync run id.'),
        audienceId: id.optional().describe('Without runId: the latest run of this audience.'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (lookup) => {
      const connection = connect();
      if (!connection) return reply(problem('DATABASE_URL is not set. Copy .env.example to .env.'));
      return reply(await readSyncRun(connection.db, connection.url, lookup));
    },
  );

  server.registerTool(
    'get_failed_ci_log',
    {
      title: 'Get the failed steps of a CI run',
      description:
        'For a failed GitHub Actions run of this repository, each failed job with its failed step and the error lines, plus the lines before each error. No setup or cleanup output. Give exactly one of runId, pr (the latest failed run at its head) or branch (its latest failed run). Reads only.',
      inputSchema: z.object({
        runId: id.optional().describe('A workflow run id.'),
        pr: id.optional().describe('A pull request number.'),
        branch: z.string().min(1).optional().describe('A branch name.'),
        before: z
          .number()
          .int()
          .min(0)
          .max(200)
          .optional()
          .describe('Lines to show before each error (default 20).'),
      }),
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (input) =>
      reply(await getFailedCiLog(input, { token: env.GITHUB_MCP_TOKEN, repo: gitHubRepo })),
  );

  return server;
}

serveStdio(createServer);
