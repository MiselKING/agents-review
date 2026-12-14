# Agents-Driven Flow

A test project to learn how to build software with AI agents. Agents do most of the development; I act as tech lead: I write issues, set the rules, review and merge. The app itself is small on purpose. The point is the agent setup around it.

**Status:** Phase 8 of 8, the write-up. The app, the agent setup and the evals are done ([build plan](docs/_project-plan.md#build-plan)).

Full plan: [docs/_project-plan.md](docs/_project-plan.md). This README is the short version.

Does the setup help? [Evaluation](docs/evaluation.md): 12 tasks run with and without it, and what changed.

## Highlights
- Agents never merge. Rulesets on `main` require a PR, green CI and my approval.
- In GitHub, Claude runs no commands in a job that holds a secret. Its edits are checked in a separate job without secrets ([CI and agent workflows](#ci-and-agent-workflows)).
- A PR can't rewrite the rules it's reviewed by. The review reads AGENTS.md, REVIEW.md and `.claude/` from `main`.
- A build follows the plan I approved. If the issue changes after I approve, the build stops.
- When fixing a bug, Claude writes a failing test first, and a hook stops it from editing tests until the fix is done.
- At most one automatic CI fix per PR, and a turn limit on every run.

## What the app does
A small audience sync tool:
- Users build an audience from customer data in a filter builder (e.g. "purchased in last 30 days AND country = DE") with a live count and a member table.
- A sync worker sends the audience in batches to a mock ad platform that rate-limits and fails some requests. Retries with backoff, idempotent writes.
- A run history page shows each sync with status, counts and errors.

![The web app calls the GraphQL API, which reads and writes Postgres. The sync worker reads audiences from Postgres, records its runs there, and sends members to the mock ad platform.](docs/app_architecture.png)

One TypeScript monorepo (pnpm workspaces + Turborepo) with 7 packages:
- `apps/web`: React app (audience builder, member table, run history)
- `apps/api`: GraphQL API (schema-first)
- `services/sync-worker`: sends audiences to the ad platform in batches
- `services/mock-destination`: fake ad platform with rate limits and random failures
- `packages/shared`: GraphQL schema and shared types
- `packages/db`: database schema, migrations and seed (Drizzle)
- `tools/mcp-dev`: MCP server that gives agents sync-run data and failed CI steps ([below](#dev-mcp-server-optional))

Postgres runs in Docker Compose with about 100k seeded rows. Nothing is hosted: everything runs locally, in the dev container and in CI.

## Run it
Install first: Node.js 26 (`.nvmrc`), pnpm 12, Docker with Compose, Git. On Windows, use Git Bash or PowerShell 7.

First time:
```bash
cp .env.example .env
pnpm install
docker compose up -d
pnpm db:migrate
pnpm db:seed
```

Every time:
```bash
docker compose up -d
pnpm dev
```
Open http://localhost:5173. The API is at http://localhost:4000/graphql, with GraphiQL there in a browser while `API_GRAPHIQL=true`. `/health` says the API is up. Ports: web 5173, API 4000, mock ad platform 4100, Postgres 5432, all set from `.env`.

- Stop: `Ctrl+C`, then `docker compose stop`.
- A program that stops with "Invalid environment variables" names what's missing: copy those lines from `.env.example` into your `.env` (it only gets copied on the first run).
- Tests and other commands: [AGENTS.md](AGENTS.md#commands). Stop `pnpm dev` before `pnpm test:e2e`, which starts its own servers on the same ports.
- View the data: `pnpm --filter ./packages/db exec drizzle-kit studio`, then open https://local.drizzle.studio.
- Before/after screenshots of the pages your change affects: `pnpm screenshot` (output in `screenshots/`, options with `--help`).

### Dev container (optional)
For letting Claude work on its own, without approving each step: a sealed-off container with a firewall and only the tokens you paste in. Not needed for everyday development. Setup and risks: [.devcontainer/README.md](.devcontainer/README.md).

## How work flows
Issue → agent builds on a branch → draft PR → CI → AI review → my review → merge. Failed CI or requested changes go back to the agent.

![An issue labelled agent goes to an agent that builds on a CI runner and opens a draft PR. CI checks run; red CI goes back to a fix agent, green goes to AI review by Claude and CodeRabbit, then my review, then merge. Requested changes go back to the agent.](docs/agent_pr_loop.png)

1. **Issue.** I write it with the issue forms or `/write-issue`.
2. **Plan** (features). I add the `agent:plan` label or comment `@claude plan`. Claude replies with a plan and changes nothing. I correct it in a comment.
3. **Build.** I add the `agent:build` label, which approves the issue and plan as they are at that moment. Claude builds, and a draft PR opens.
4. **CI.** If it fails, Claude gets the failed logs and pushes one fix. If that fails too, I take over.
5. **Review.** Once CI passes, the draft is marked ready, Claude reviews it against [REVIEW.md](REVIEW.md), and CodeRabbit is asked to review after I approve the request.
6. **Changes.** I comment `@claude ...` on the PR, in a review or on a line of the diff. Claude pushes the changes, and CI and the reviews run again.
7. **Merge.** Only I merge, with green CI.

Side flows:
- **Renovate** is off for now: `"enabled": false` in `renovate.json`; delete that line to turn it back on. When on, it opens dependency PRs weekly. New versions wait 3 days (`minimumReleaseAge` in `renovate.json` and `pnpm-workspace.yaml`). Claude doesn't review or fix them on its own; comment `@claude` if CI fails. Approve and merge, or close to skip. Don't push to Renovate's branches or resolve their conflicts by hand: it stops rebasing a branch someone else changed.
- **Visual changes**: the "visual change" issue form, then the `agent:build` label as usual. CI can't attach images to a PR yet, so run `/screenshot-ui` locally on the branch to check the result and post the screenshots.
- **Security**: CodeQL, secret scanning and Dependabot alerts run without AI. REVIEW.md has a "Sensitive paths" checklist that the reviews go through when a PR touches the sync worker, `.github/`, agent config or config files.

## CI and agent workflows
All in `.github/workflows/`. Workflows started by comments, labels or a finished CI run always run as they are on `main`, so a PR can't change how it's handled.

| Workflow | Starts when | What it does |
|---|---|---|
| `ci.yml` | Every PR, and pushes to `main` | Lint, typecheck, unit tests, codegen and format checks; database and e2e tests; workflow lint. One required check, `ci`, sums them up |
| `claude-label.yml` | `agent:plan` or `agent:build` is added to an issue | Checks the person has write access and records the issue as it was at that moment, then hands off to `claude-work.yml` |
| `claude-mention.yml` | A comment with `@claude` on an issue or PR | `@claude plan` gets a plan (Opus). Anything else gets done (Sonnet) |
| `claude-review-mention.yml` | `@claude` in a PR review or a comment on a diff line | Only signals. GitHub runs these events with the PR's own code and no secrets, so `claude-mention.yml` then picks the comment up on `main` |
| `after-ci.yml` | CI finishes on a PR | Passed: mark a draft ready, Claude reviews, CodeRabbit is asked to review. Failed: one automatic fix through `claude-work.yml` |
| `claude-work.yml` | Called by the three Claude workflows above | Does the actual work, in four jobs (below) |

`claude-work.yml` splits each run so that no job both holds a secret and runs something untrusted (issue text, the branch's code, anything Claude writes):
1. **ack**: posts "Working on it" with the App's token.
2. **work**: Claude reads and edits files with the Claude token. No shell commands, and only comments by people with write access. Its changes go on as a patch.
3. **check**: no secrets. Applies the patch, runs codegen and format, then lint, typecheck and unit tests.
4. **publish**: the App's token, no Claude. Refuses changes to agent config, `.github/` and symlinks, then commits, pushes, opens the draft PR and posts Claude's reply.

The review in `after-ci.yml` follows the same idea: Claude only reads, the rules come from `main`, and a separate job posts its review.

## GitHub setup
What the workflows rely on, and why each piece exists. The problems behind these choices are under [Setup traps](docs/_project-plan.md#setup-traps) in the plan.

- **GitHub App**: the bot that pushes, opens PRs and comments (Contents, Pull requests and Issues: read and write; no Workflows, so it can't change workflow files). Its pushes start CI, unlike pushes made with the default `GITHUB_TOKEN`. Its tokens last an hour.
- **Environment `claude`** (only `main`): the `CLAUDE_CODE_OAUTH_TOKEN` secret from `claude setup-token`. Only the jobs where Claude runs get it.
- **Environment `publish`** (only `main`): the App's private key (`APP_PRIVATE_KEY` secret) and Client ID (`APP_CLIENT_ID` variable). Only the jobs that post or push get it.
- **Environment `coderabbit`** (only `main`, I'm the required reviewer): `CODERABBIT_REQUEST_TOKEN`, my fine-grained token for this repo with Pull requests write. CodeRabbit ignores review requests from the App, so the request is posted as me, and each one waits for my approval.
- **Repository variable `APP_BOT_LOGIN`**: the App's slug (from `github.com/apps/<slug>`) plus `[bot]`. The only bot allowed to start Claude, so CI on the App's pushes can be reviewed and fixed.
- **Rulesets on `main`**: PR required, `ci` must pass, squash only, no force pushes, 1 approval. I merge my own PRs through an admin bypass. No force pushes on any branch except Renovate's.
- **CodeRabbit**: installed, automatic reviews off, with a review seat for the App's bot (it skips PRs opened by a bot without one). Uses REVIEW.md as its guidelines.
- **CodeQL**, **Dependabot alerts** and **secret scanning**: turned on in the repo settings. **Renovate**: installed, turned off in `renovate.json`.

## Agent setup
Everything an agent needs is in the repo, so a clone, the dev container and CI all get the same setup.

**Rules**
- [AGENTS.md](AGENTS.md): rules for every agent: commands, conventions, boundaries, definition of done. [CLAUDE.md](CLAUDE.md) only imports it.
- [REVIEW.md](REVIEW.md): how Claude and CodeRabbit review: bugs, security, acceptance criteria, what's a nit.

**Guardrails**
- `.claude/settings.json`: what Claude may do, must ask about, or can never do. In the dev container, agent config can't be edited at all.
- Claude hooks in `.claude/hooks/` (local runs only, not in GitHub):
  - before an edit: blocks test files while `fix-bug` has them locked (`.test-lock`)
  - after an edit: formats and lints the file
  - before Claude finishes: lint and typecheck must pass
- Git hooks in `.githooks/`, for every agent and person: no commit or push on `main`. `pnpm install` turns them on.

**Skills** in `.claude/skills/`. Claude uses one when the task fits, or you type `/<name>`.
- `fix-bug`: writes a test that reproduces the bug and shows it failing, locks the test files, then fixes the code until all tests pass
- `write-tests`: picks unit, database or e2e, names a test to copy, and gives the command for one file
- `add-graphql-field`: the order of steps for a GraphQL change: schema, codegen, resolvers, tests, web queries
- `screenshot-ui`: before/after screenshots of the pages a change affects, checked against the issue and attached to the PR once you agree
- `write-issue`: turns short notes into an issue that matches the forms. Only when you type `/write-issue`

### MCP servers (optional)
Both are in `.mcp.json`, only read, and aren't loaded by the Claude runs in GitHub. Without them, Claude Code works as before.

#### GitHub MCP server (optional)
Lets Claude read issues, PRs and CI logs (`github`).
1. Create a fine-grained token: github.com → Settings → Developer settings → Personal access tokens → Fine-grained tokens. Only this repo; Read-only for Actions, Contents, Issues and Pull requests; set an expiry date.
2. Set it as `GITHUB_MCP_TOKEN` in your environment, not in `.env`. Windows: `setx GITHUB_MCP_TOKEN "<token>"`, then restart VS Code. Dev container: see [.devcontainer/README.md](.devcontainer/README.md#start).
3. Start Claude Code, approve `github` when asked, and check `/mcp`.

Lockdown mode is off: it hid CodeRabbit's reviews and failed on PRs with Claude's inline comments.

#### Dev MCP server (optional)
`mcp-dev`, in `tools/mcp-dev`. To turn it on: run `pnpm install`, start Claude Code, approve `mcp-dev`, check `/mcp`.
- `get_sync_run`: a sync run with its audience, counts, error and batches, by `runId` or the latest one. Needs Postgres up.
- `get_failed_ci_log`: the failed steps of a CI run and their error lines, by `runId`, `pr` or `branch`. Needs `GITHUB_MCP_TOKEN`. Doesn't work in the dev container, whose firewall blocks the host GitHub serves logs from.
