import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { getFailedCiLog, parseRemote, trimJobLog, type CiLogDeps } from './ci-log.ts';

// A real job log, trimmed, without its color codes: gh refuses to show a diff with terminal escapes.
const fixture = readFileSync(new URL('fixtures/failed-db-tests.txt', import.meta.url), 'utf8');

const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, '0')}.0000000Z`;
/** A job log with a timestamp on every line, as GitHub serves it. */
const log = (...lines: string[]) => lines.map((line, n) => `${at(n)} ${line}`).join('\n');

describe('trimJobLog', () => {
  it('keeps the failed step and its errors, without setup, cleanup or timestamps', () => {
    const out = trimJobLog(fixture);
    expect(out.startsWith('Run pnpm test:db\n')).toBe(true);
    expect(out).toContain('##[error]AssertionError: expected');
    // The error's continuation lines hold the diff.
    expect(out).toContain('-   "memberCount": 8703,');
    expect(out).toContain('##[error]Process completed with exit code 1.');
    expect(out).not.toMatch(/Runner Image|actions\/checkout|Post job cleanup|orphan processes/);
    expect(out).not.toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/m);
  });

  it('removes terminal color codes, as GitHub serves them', () => {
    const esc = String.fromCharCode(27);
    const colored = log(
      '##[group]Run pnpm test:db',
      `${esc}[36;1mpnpm test:db${esc}[0m`,
      `${esc}[31m${esc}[1mFAIL${esc}[22m${esc}[39m src/a.test.ts`,
      '##[error]boom',
    );
    expect(trimJobLog(colored)).toBe(
      'Run pnpm test:db\npnpm test:db\nFAIL src/a.test.ts\n##[error]boom',
    );
  });

  it('shows `before` lines before an error, never crossing into the step before', () => {
    const steps = log(
      '##[group]Run step one',
      'one output',
      '##[group]Run step two',
      'a',
      'b',
      'c',
      '##[error]boom',
    );
    expect(trimJobLog(steps, { before: 2 })).toBe('Run step two\n…\nb\nc\n##[error]boom');
    expect(trimJobLog(steps, { before: 10 })).toBe('Run step two\na\nb\nc\n##[error]boom');
  });

  it('merges errors whose context overlaps, and separates the rest', () => {
    const lines = log(
      '##[group]Run tests',
      ...Array.from({ length: 6 }, (_, i) => `line ${i}`),
      '##[error]first',
      'between',
      '##[error]second',
      ...Array.from({ length: 6 }, (_, i) => `later ${i}`),
      '##[error]third',
    );
    expect(trimJobLog(lines, { before: 1 })).toBe(
      [
        'Run tests',
        '…',
        'line 5',
        '##[error]first',
        'between',
        '##[error]second',
        '…',
        'later 5',
        '##[error]third',
      ].join('\n'),
    );
  });

  it('cuts from the front to fit, keeping the errors at the end', () => {
    const lines = log(
      '##[group]Run tests',
      ...Array.from({ length: 50 }, () => 'x'.repeat(40)),
      '##[error]boom',
    );
    const out = trimJobLog(lines, { before: 50, maxBytes: 200 });
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(200);
    expect(out.startsWith('… (cut to fit)\n')).toBe(true);
    expect(out.endsWith('##[error]boom')).toBe(true);
  });

  it('without an error line, shows the end of the last step', () => {
    const lines = log('##[group]Run tests', 'a', 'b', 'c', 'Post job cleanup.', 'cleanup');
    expect(trimJobLog(lines, { before: 2 })).toBe('Run tests\n…\nb\nc');
  });
});

describe('parseRemote', () => {
  it.each([
    'https://github.com/MiselKING/agents-review.git',
    'https://github.com/MiselKING/agents-review',
    'git@github.com:MiselKING/agents-review.git',
    'ssh://git@github.com/MiselKING/agents-review.git\n',
  ])('reads %s', (url) => {
    expect(parseRemote(url)).toEqual({ owner: 'MiselKING', repo: 'agents-review' });
  });

  it('rejects other hosts', () => {
    expect(parseRemote('https://gitlab.com/a/b.git')).toBeUndefined();
  });
});

const repo = { owner: 'o', repo: 'r' };
const API = 'https://api.github.com/repos/o/r';
const run = (id: number, conclusion: string) => ({
  id,
  name: 'CI',
  status: 'completed',
  conclusion,
  html_url: `https://github.com/o/r/actions/runs/${id}`,
});
const failedJob = {
  id: 7,
  name: 'setup',
  conclusion: 'failure',
  steps: [
    { name: 'Checkout', conclusion: 'success' },
    { name: 'Database tests', conclusion: 'failure' },
  ],
};

/** A fetch that answers from `routes` by URL and records each request. */
function stubFetch(routes: Record<string, unknown>) {
  const requests: { url: string; method: string | undefined; auth: string | null }[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    requests.push({
      url,
      method: init?.method,
      auth: new Headers(init?.headers).get('authorization'),
    });
    if (!(url in routes)) return Promise.resolve(new Response('not found', { status: 404 }));
    const body = routes[url];
    return Promise.resolve(typeof body === 'string' ? new Response(body) : Response.json(body));
  };
  return { fetchImpl, requests };
}

const deps = (fetchImpl: typeof fetch): CiLogDeps => ({
  token: 'secret',
  repo: () => Promise.resolve(repo),
  fetch: fetchImpl,
});

describe('getFailedCiLog', () => {
  it('reports each failed job with its failed step and errors, using only GET', async () => {
    const { fetchImpl, requests } = stubFetch({
      [`${API}/actions/runs/1`]: run(1, 'failure'),
      [`${API}/actions/runs/1/jobs?filter=latest&per_page=100`]: {
        jobs: [{ id: 6, name: 'lint', conclusion: 'success', steps: [] }, failedJob],
      },
      [`${API}/actions/jobs/7/logs`]: fixture,
    });
    const result = await getFailedCiLog({ runId: 1 }, deps(fetchImpl));

    expect(result.isError).toBeUndefined();
    expect(result.text).toMatch(
      /^Run 1 · CI · failure · https:\/\/github\.com\/o\/r\/actions\/runs\/1\n/,
    );
    expect(result.text).toContain('## Job "setup", failed step "Database tests"');
    expect(result.text).toContain('##[error]AssertionError');
    expect(result.text).not.toContain('lint');
    expect(requests.every((request) => request.method === 'GET')).toBe(true);
    expect(requests.every((request) => request.auth === 'Bearer secret')).toBe(true);
  });

  it('says so when no job failed', async () => {
    const { fetchImpl } = stubFetch({
      [`${API}/actions/runs/2`]: run(2, 'success'),
      [`${API}/actions/runs/2/jobs?filter=latest&per_page=100`]: {
        jobs: [{ id: 6, name: 'lint', conclusion: 'success' }],
      },
    });
    expect((await getFailedCiLog({ runId: 2 }, deps(fetchImpl))).text).toMatch(
      /success · .*\nNo job failed\.$/,
    );
  });

  it("finds the latest failed run at a PR's head", async () => {
    const { fetchImpl, requests } = stubFetch({
      [`${API}/pulls/5`]: { head: { sha: 'abc1234def' } },
      [`${API}/actions/runs?head_sha=abc1234def&status=failure&per_page=1`]: {
        workflow_runs: [run(3, 'failure')],
      },
      [`${API}/actions/runs/3/jobs?filter=latest&per_page=100`]: { jobs: [failedJob] },
      [`${API}/actions/jobs/7/logs`]: fixture,
    });
    const result = await getFailedCiLog({ pr: 5 }, deps(fetchImpl));
    expect(result.text).toMatch(/^Run 3 · /);
    expect(requests.map((request) => request.url)).toContain(`${API}/pulls/5`);
  });

  it('says so when a branch has no failed run', async () => {
    const { fetchImpl } = stubFetch({
      [`${API}/actions/runs?branch=feat%2Fx&status=failure&per_page=1`]: { workflow_runs: [] },
    });
    expect((await getFailedCiLog({ branch: 'feat/x' }, deps(fetchImpl))).text).toBe(
      'No failed workflow run for branch feat/x.',
    );
  });

  it('reports a GitHub error as a tool problem', async () => {
    const { fetchImpl } = stubFetch({});
    const result = await getFailedCiLog({ runId: 9 }, deps(fetchImpl));
    expect(result).toEqual({
      text: 'GitHub answered 404 for GET /repos/o/r/actions/runs/9.',
      isError: true,
    });
  });

  it('needs exactly one input and a token, before calling GitHub', async () => {
    const { fetchImpl, requests } = stubFetch({});
    expect(await getFailedCiLog({}, deps(fetchImpl))).toMatchObject({ isError: true });
    expect(await getFailedCiLog({ runId: 1, pr: 2 }, deps(fetchImpl))).toMatchObject({
      isError: true,
    });
    const noToken = await getFailedCiLog({ runId: 1 }, { ...deps(fetchImpl), token: undefined });
    expect(noToken.isError).toBe(true);
    expect(noToken.text).toContain('GITHUB_MCP_TOKEN is not set');
    expect(requests).toEqual([]);
  });
});
