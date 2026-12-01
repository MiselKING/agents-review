import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  CUT_MARKER,
  getFailedCiLog,
  parseRemote,
  TOTAL_BYTES,
  trimJobLog,
  type CiLogDeps,
} from './ci-log.ts';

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

  it('fits the marker and the kept lines exactly into the budget', () => {
    const lines = log(
      '##[group]Run tests',
      ...Array.from({ length: 10 }, (_, i) => `line ${i}`),
      '##[error]boom',
    );
    const whole = trimJobLog(lines, { before: 50, maxBytes: 1e6 }).split('\n');
    const three = `${CUT_MARKER}\n${whole.slice(-3).join('\n')}`;
    const budget = Buffer.byteLength(three);
    expect(trimJobLog(lines, { before: 50, maxBytes: budget })).toBe(three);
    // One byte less leaves room for two lines only.
    expect(trimJobLog(lines, { before: 50, maxBytes: budget - 1 })).toBe(
      `${CUT_MARKER}\n${whole.slice(-2).join('\n')}`,
    );
  });

  it('keeps the start of an error line too long for the budget, never dropping it', () => {
    const lines = log('##[group]Run tests', `##[error]${'é'.repeat(500)}`);
    const out = trimJobLog(lines, { maxBytes: 100 });
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(100);
    expect(out.startsWith(`${CUT_MARKER}\n##[error]éé`)).toBe(true);
    expect(out.endsWith('é…')).toBe(true);
  });

  it('keeps cleanup out of a step, and shows an error in cleanup under its own header', () => {
    const lines = log(
      '##[group]Run tests',
      'a',
      '##[error]test failed',
      'Post job cleanup.',
      'cleanup output',
      '##[error]cleanup failed',
    );
    expect(trimJobLog(lines, { before: 1 })).toBe(
      [
        'Run tests',
        'a',
        '##[error]test failed',
        'Post job cleanup.',
        'cleanup output',
        '##[error]cleanup failed',
      ].join('\n'),
    );
  });

  // Each case took minutes when every error line scanned back for its step or forward over its
  // continuation lines; the test timeout only catches that.
  it.each([
    ['error lines in one step', `${at(1)} ##[error]boom`],
    ['continuation lines that look like errors', '##[error]boom'],
  ])('trims a log with 200,000 %s in one pass', (_name, errorLine) => {
    const lines = [`${at(0)} ##[group]Run tests`, `${at(1)} ##[error]first`];
    for (let i = 0; i < 200_000; i++) lines.push(errorLine);
    const out = trimJobLog(lines.join('\n'), { maxBytes: 1000 });
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(1000);
    expect(out.startsWith(`${CUT_MARKER}\n`)).toBe(true);
    expect(out.endsWith('\n##[error]boom')).toBe(true);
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

/** What trimJobLog makes of a one-step log with an error line of `size` x's. */
const excerpt = (size: number) => `Run tests\n##[error]${'x'.repeat(size)}`;
/** The bytes of a job's part of the reply. */
const part = (name: string, size: number) =>
  Buffer.byteLength(`\n## Job "${name}", failed step "Database tests"\n${excerpt(size)}`);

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

  it('counts line breaks and the notice, so the reply never exceeds TOTAL_BYTES', async () => {
    // Three jobs whose header and parts add up to exactly TOTAL_BYTES, before line breaks.
    const header = `Run 4 · CI · failure · https://github.com/o/r/actions/runs/4`;
    const last =
      TOTAL_BYTES -
      Buffer.byteLength(header) -
      part('job 1', 8100) -
      part('job 2', 8100) -
      part('job 3', 0);
    const sizes = [8100, 8100, last];
    expect(Buffer.byteLength(excerpt(last))).toBeLessThanOrEqual(8192);

    const jobs = sizes.map((_, i) => ({
      id: 11 + i,
      name: `job ${i + 1}`,
      conclusion: 'failure',
      steps: failedJob.steps,
    }));
    const { fetchImpl } = stubFetch({
      [`${API}/actions/runs/4`]: run(4, 'failure'),
      [`${API}/actions/runs/4/jobs?filter=latest&per_page=100`]: { jobs },
      ...Object.fromEntries(
        jobs.map((job, i) => [
          `${API}/actions/jobs/${job.id}/logs`,
          log('##[group]Run tests', `##[error]${'x'.repeat(sizes[i] ?? 0)}`),
        ]),
      ),
    });
    const { text } = await getFailedCiLog({ runId: 4 }, deps(fetchImpl));
    expect(text.startsWith(`${header}\n`)).toBe(true);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(TOTAL_BYTES);
    expect(text).toContain('## Job "job 2"');
    expect(text).not.toContain('## Job "job 3"');
    expect(text.endsWith('… 1 more failed job(s) left out to keep this short.')).toBe(true);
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
