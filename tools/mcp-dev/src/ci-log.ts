import * as z from 'zod/v4';

import { problem, type ToolText } from './result.ts';

const BOM_CHAR = String.fromCodePoint(0xfeff);
const BOM = new RegExp(`^${BOM_CHAR}`);
const TIMESTAMP = new RegExp(
  String.raw`^${BOM_CHAR}?\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z ?`,
);
const ANSI = new RegExp(String.raw`\u001b\[[0-9;]*[A-Za-z]`, 'g');
const STEP_START = '##[group]Run ';
const JOB_END = new Set(['Post job cleanup.', 'Cleaning up orphan processes']);
const MAX_JOBS = 10;

export const PER_JOB_BYTES = 8 * 1024;
export const TOTAL_BYTES = 24 * 1024;
// The "more failed jobs left out" notice and its line break fit in this many bytes.
const NOTICE_ROOM = 100;

type Line = { text: string; stamped: boolean };

const bytes = (text: string) => Buffer.byteLength(text, 'utf8');
const isSectionStart = (text: string) => text.startsWith(STEP_START) || JOB_END.has(text);

function parseLines(log: string): Line[] {
  return log.split(/\r?\n/).map((raw) => {
    const stamped = TIMESTAMP.test(raw);
    return { text: raw.replace(TIMESTAMP, '').replace(ANSI, '').replace(BOM, ''), stamped };
  });
}

export const CUT_MARKER = '… (cut to fit)';

/** The start of `text` that fits in `budget` bytes, never splitting a character. */
function cutToBytes(text: string, budget: number): string {
  let out = '';
  let used = 0;
  for (const char of text) {
    used += bytes(char);
    if (used > budget) break;
    out += char;
  }
  return out;
}

/**
 * The marker, then the end of `lines` that fits in `budget` bytes with it. A last line that
 * alone is too long keeps its start, so an error line is never dropped whole.
 */
function fitEnd(lines: string[], budget: number): string {
  const room = budget - bytes(CUT_MARKER) - 1;
  const kept: string[] = [];
  let used = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? '';
    const cost = bytes(line) + (kept.length > 0 ? 1 : 0);
    if (used + cost > room) {
      if (kept.length === 0) kept.push(`${cutToBytes(line, room - bytes('…'))}…`);
      break;
    }
    kept.unshift(line);
    used += cost;
  }
  return [CUT_MARKER, ...kept].join('\n');
}

/**
 * The parts of a job log that explain a failure: each `##[error]` line with its continuation
 * lines and up to `before` lines before it, within its section, under the section's header.
 * A section is a step (`Run …`) or the job's cleanup (`Post job cleanup.`), so a test's error
 * never pulls in cleanup output, and an error in cleanup shows under its own header. Other
 * setup and cleanup output is left out. Without any `##[error]`, the last lines of the last step.
 */
export function trimJobLog(
  log: string,
  { before = 20, maxBytes = PER_JOB_BYTES }: { before?: number; maxBytes?: number } = {},
): string {
  const lines = parseLines(log);
  const stepStartAt = (index: number) => {
    for (let i = index; i >= 0; i--) if (isSectionStart(lines[i]?.text ?? '')) return i;
    return -1;
  };
  const headerOf = (index: number) => {
    const text = lines[index]?.text ?? '';
    return text.startsWith(STEP_START) ? text.slice('##[group]'.length) : text;
  };

  const windows: { header: number; start: number; end: number }[] = [];
  // Both carry over between error lines, so a log with many errors is still read once.
  let section = -1;
  let continuationEnd = -1;
  lines.forEach((line, index) => {
    if (isSectionStart(line.text)) section = index;
    if (!line.text.startsWith('##[error]')) return;
    const start = Math.max(section + 1, index - before);
    let end = Math.max(index, continuationEnd);
    while (end + 1 < lines.length && lines[end + 1]?.stamped === false) end++;
    continuationEnd = end;
    const last = windows.at(-1);
    if (last && last.header === section && start <= last.end + 1)
      last.end = Math.max(last.end, end);
    else windows.push({ header: section, start, end });
  });

  if (windows.length === 0) {
    const jobEnd = lines.findIndex((line) => JOB_END.has(line.text));
    const end = (jobEnd === -1 ? lines.length : jobEnd) - 1;
    const header = stepStartAt(end);
    windows.push({ header, start: Math.max(header + 1, end - before + 1), end });
  }

  const out: string[] = [];
  let shownHeader = -2;
  let shownEnd = -2;
  for (const { header, start, end } of windows) {
    if (header !== shownHeader) {
      out.push(header === -1 ? '(before the first step)' : headerOf(header));
      shownHeader = header;
      shownEnd = header;
    }
    if (start > shownEnd + 1) out.push('…');
    shownEnd = end;
    for (let i = start; i <= end; i++) {
      const text = lines[i]?.text ?? '';
      if (text !== '##[endgroup]') out.push(text);
    }
  }
  return bytes(out.join('\n')) > maxBytes ? fitEnd(out, maxBytes) : out.join('\n');
}

export type Repo = { owner: string; repo: string };

/** The GitHub owner and repository of a git remote URL, in HTTPS or SSH form. */
export function parseRemote(url: string): Repo | undefined {
  const match = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url.trim());
  return match?.[1] && match[2] ? { owner: match[1], repo: match[2] } : undefined;
}

const WorkflowRun = z.object({
  id: z.number(),
  name: z.string(),
  status: z.string(),
  conclusion: z.string().nullable(),
  html_url: z.string(),
});
const WorkflowRuns = z.object({ workflow_runs: z.array(WorkflowRun) });
const PullRequest = z.object({ head: z.object({ sha: z.string() }) });
const Jobs = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      conclusion: z.string().nullable(),
      steps: z.array(z.object({ name: z.string(), conclusion: z.string().nullable() })).optional(),
    }),
  ),
});

class GitHubError extends Error {}

/** Only GET requests, so the tool can't change anything on GitHub. */
function gitHub(token: string, fetchImpl: typeof fetch) {
  const get = async (path: string) => {
    const response = await fetchImpl(`https://api.github.com/${path}`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'agents-review-mcp-dev',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!response.ok) throw new GitHubError(`GitHub answered ${response.status} for GET /${path}.`);
    return response;
  };
  return {
    json: async <T>(path: string, schema: z.ZodType<T>) =>
      schema.parse(await (await get(path)).json()),
    text: async (path: string) => (await get(path)).text(),
  };
}

export type CiLogInput = { runId?: number; pr?: number; branch?: string; before?: number };
export type CiLogDeps = {
  token: string | undefined;
  repo: () => Promise<Repo>;
  fetch?: typeof fetch;
};

/** The failed steps of a workflow run, given by id, or the latest failed run of a PR or branch. */
export async function getFailedCiLog(input: CiLogInput, deps: CiLogDeps): Promise<ToolText> {
  const given = [input.runId, input.pr, input.branch].filter((value) => value !== undefined);
  if (given.length !== 1) return problem('Pass exactly one of runId, pr or branch.');
  if (!deps.token) {
    return problem(
      'GITHUB_MCP_TOKEN is not set, so the CI logs cannot be read. See "GitHub MCP server" in the README.',
    );
  }
  const github = gitHub(deps.token, deps.fetch ?? fetch);
  const { owner, repo } = await deps.repo();
  const base = `repos/${owner}/${repo}`;

  try {
    let run: z.infer<typeof WorkflowRun> | undefined;
    if (input.runId !== undefined) {
      run = await github.json(`${base}/actions/runs/${input.runId}`, WorkflowRun);
    } else {
      let query: string;
      let what: string;
      if (input.pr !== undefined) {
        const pull = await github.json(`${base}/pulls/${input.pr}`, PullRequest);
        query = `head_sha=${pull.head.sha}`;
        what = `PR #${input.pr} at ${pull.head.sha.slice(0, 7)}`;
      } else {
        query = `branch=${encodeURIComponent(input.branch ?? '')}`;
        what = `branch ${input.branch}`;
      }
      const { workflow_runs: runs } = await github.json(
        `${base}/actions/runs?${query}&status=failure&per_page=1`,
        WorkflowRuns,
      );
      run = runs[0];
      if (!run) return { text: `No failed workflow run for ${what}.` };
    }

    const header = `Run ${run.id} · ${run.name} · ${run.conclusion ?? run.status} · ${run.html_url}`;
    const { jobs } = await github.json(
      `${base}/actions/runs/${run.id}/jobs?filter=latest&per_page=100`,
      Jobs,
    );
    const failed = jobs.filter((job) => job.conclusion === 'failure');
    if (failed.length === 0) return { text: `${header}\nNo job failed.` };

    const shown = failed.slice(0, MAX_JOBS);
    const logs = await Promise.all(
      shown.map((job) => github.text(`${base}/actions/jobs/${job.id}/logs`)),
    );
    const parts = [header];
    let used = bytes(header);
    for (const [index, job] of shown.entries()) {
      const step = job.steps?.find((s) => s.conclusion === 'failure')?.name ?? 'unknown';
      const excerpt = trimJobLog(logs[index] ?? '', { before: input.before });
      const part = `\n## Job "${job.name}", failed step "${step}"\n${excerpt}`;
      // One byte for the line break that joins it, and room for the notice if jobs remain.
      const cost = 1 + bytes(part);
      const reserve = index + 1 < failed.length ? NOTICE_ROOM : 0;
      if (used + cost + reserve > TOTAL_BYTES) break;
      parts.push(part);
      used += cost;
    }
    const left = failed.length - (parts.length - 1);
    if (left > 0) parts.push(`\n… ${left} more failed job(s) left out to keep this short.`);
    return { text: parts.join('\n') };
  } catch (error) {
    if (error instanceof GitHubError) return problem(error.message);
    throw error;
  }
}
