# Agents-Driven Flow

Repo: `agents-review` (public). Project name may change.

A test project to learn how to build software with AI agents. Agents do most of the development; I act as tech lead: I write issues, set the rules, review and merge. The app itself is small on purpose. The point is the agent setup around it.

**Status:** Phase 4 of 8, GitHub automation ([build plan](docs/_project-plan.md#build-plan)). All 6 app features are built; the eval snapshot and the bare eval runs are next.

Full plan: [docs/_project-plan.md](docs/_project-plan.md). This README is the short version.

## What the app does
A small audience sync tool:
- Users build an audience from customer data in a filter builder (e.g. "purchased in last 30 days AND country = DE") with a live count and a member table.
- A sync worker sends the audience in batches to a mock ad platform that rate-limits and fails some requests. Retries with backoff, idempotent writes.
- A run history page shows each sync with status, counts and errors.

## Architecture
![The web app calls the GraphQL API, which reads and writes Postgres. The sync worker reads audiences from Postgres, records its runs there, and sends members to the mock ad platform.](docs/app_architecture.png)

One monorepo (pnpm workspaces + Turborepo) with 6 packages today and a 7th planned:
- `apps/web`: React app (audience builder, member table, run history)
- `apps/api`: GraphQL API (schema-first)
- `services/sync-worker`: sends audiences to the ad platform in batches
- `services/mock-destination`: fake ad platform with rate limits and random failures
- `packages/shared`: GraphQL schema and shared types
- `packages/db`: database schema, migrations and seed
- `tools/mcp-dev`: custom MCP server that gives agents sync-run data and the failed steps of CI runs ([below](#dev-mcp-server-optional))

Postgres runs in Docker Compose with about 100k seeded rows. Nothing is hosted. Everything runs locally, in the dev container and in CI.

Local ports (defaults, all set from env so parallel worktrees can shift them): web 5173, API 4000, mock ad platform 4100, Postgres 5432.

## Prerequisites
Install these first:

| Tool | Version | Get it |
|---|---|---|
| Node.js | 26 | [nodejs.org](https://nodejs.org) or a version manager like nvm or fnm (the repo's `.nvmrc` says 26) |
| pnpm | 12 | [pnpm.io/installation](https://pnpm.io/installation) |
| Docker | with Compose (`docker compose`) | [Docker Desktop](https://www.docker.com/products/docker-desktop/) on Windows and macOS, Docker Engine on Linux |
| Git | any recent | [git-scm.com](https://git-scm.com) |

## Run it
On Windows, use Git Bash or PowerShell 7 (the commands use `cp` and `&&`).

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
Open http://localhost:5173. The API is at http://localhost:4000/graphql.

View the data: `pnpm --filter ./packages/db exec drizzle-kit studio`, then open https://local.drizzle.studio.

Screenshots of the pages your change affects, before (`origin/main`) and after (your changes): `pnpm screenshot`. They go to `screenshots/`; `pnpm screenshot --help` lists the options.

Stop: `Ctrl+C`, then `docker compose stop`. Tests and other commands are in [AGENTS.md](AGENTS.md#commands).

Stop `pnpm dev` (`Ctrl+C`) before `pnpm test:e2e`: the e2e run starts its own API and web app on the same ports and stops if they're busy.

## Dev container (optional)
Use it when Claude should work on its own, without you approving each step, for example a long task or a batch of test runs. Claude then works in a sealed-off container with a firewall and only the tokens you paste in. For everyday development you don't need it.

Setup, start, run, stop and risks: [.devcontainer/README.md](.devcontainer/README.md).

## The agent setup
Flow: issue → agent builds on a branch → draft PR → CI → AI review → my review → merge. Agents never merge. Failed CI or requested changes go back to the agent.

![An issue labelled agent goes to an agent that builds on a CI runner and opens a draft PR. CI checks run; red CI goes back to a fix agent, green goes to AI review by Claude and CodeRabbit, then my review, then merge. Requested changes go back to the agent.](docs/agent_pr_loop.png)
- Agents: Claude Code (main, local + Claude Code Action in GitHub), Copilot cloud agent (optional comparison, one month of Copilot Pro)
- Reviewers: Claude, CodeRabbit, Copilot code review (about 5 PRs)
- Agent config: AGENTS.md (rules for every agent), CLAUDE.md (`@AGENTS.md`), `.claude/settings.json` (Claude permissions: what's blocked and what needs approval), REVIEW.md, skills (below), hooks in `.claude/hooks/`, off in GitHub Actions runs (test files locked while `fix-bug` fixes the code, format and lint after each edit, lint and typecheck before Claude finishes), git hooks in `.githooks/` for every agent and person (no commit or push on `main`; `pnpm install` turns them on), `.mcp.json` (GitHub's MCP server, read-only, [below](#github-mcp-server-optional)), dev container with a default-deny firewall, where agents can't edit agent config. For all agents, GitHub rulesets on `main` and CI checks are what enforce the rules. Details in the plan.
- Skills in `.claude/skills/`: Claude uses one when the task fits, or you type `/<name>`
  - `fix-bug`: fixes a bug test-first
    - writes a test that reproduces the bug and shows it failing
    - locks test files (`.test-lock`), so Claude fixes the code, not the test
    - fixes the code until the test and `pnpm test` pass, then removes the lock
    - in GitHub Actions runs there are no commands or hooks, so it only writes the test first
  - `write-tests`: picks unit, database or e2e, names a test to copy, and gives the command for one file
  - `add-graphql-field`: the order of steps for a GraphQL change: schema, codegen, resolvers, tests, web queries
  - `screenshot-ui`: takes before/after screenshots of the pages a change affects with `pnpm screenshot`, looks at the ones that changed, checks the issue's acceptance criteria, and attaches them to the PR once you agree
  - `write-issue`: turns short notes into an issue that matches the forms. Only when you type `/write-issue`
- Writing issues: the issue forms on GitHub, or `/write-issue` in Claude Code with short notes (format in `.claude/skills/write-issue/SKILL.md`)
- Side flows:
  - Renovate dependency PRs, weekly
    - Approve and merge one once CI passes, or close it to skip that update.
    - After a merge, Renovate rebases its other PRs itself. Don't resolve their conflicts by hand or push to their branches: Renovate stops rebasing a branch someone else changed.
    - `renovate/stability-days` can stay pending; it isn't a required check.
    - New versions wait 3 days, indirect ones too: `minimumReleaseAge` in `renovate.json` and in `pnpm-workspace.yaml`.
  - Dependabot alerts + CodeQL in project settings
  - Visual change requests
- Measurement: 12 fixed tasks, run with a bare setup (Phase 4) and the full setup (Phase 7), 2 runs each
- All tools free on a public repo. The only paid extra is the optional Copilot comparison: one month of Copilot Pro ($10).

### GitHub MCP server (optional)
Lets Claude Code read issues, PRs and CI logs. `.mcp.json` sets it to read-only. Lockdown mode is off: it hid CodeRabbit's reviews and failed on PRs with Claude's inline review comments. The Claude runs in GitHub Actions don't load it.
1. Create a fine-grained token: github.com → Settings → Developer settings → Personal access tokens → Fine-grained tokens. Repository access: only `agents-review`. Permissions, all Read-only: Actions, Contents, Issues, Pull requests. Set an expiry date.
2. Set it as `GITHUB_MCP_TOKEN` in your environment, not in `.env`. Windows: `setx GITHUB_MCP_TOKEN "<token>"`, then restart VS Code. Dev container: see [.devcontainer/README.md](.devcontainer/README.md#start).
3. Start Claude Code, approve the `github` server when asked, and check `/mcp`.

Without the token, Claude Code works as before; `/mcp` shows `github` as failed.

### Dev MCP server (optional)
`tools/mcp-dev`, listed in `.mcp.json` as `mcp-dev`. Both tools only read; the Claude runs in GitHub Actions don't load it.
- `get_sync_run`: a sync run with its audience, counts, error and batches, from the local database. By `runId`, or the latest run (`audienceId` for one audience). Needs Postgres up (`docker compose up -d`).
- `get_failed_ci_log`: the failed steps of a CI run and their error lines, without setup or cleanup output. By `runId`, `pr` or `branch`. Needs `GITHUB_MCP_TOKEN` (above). Works locally, not in the dev container: its firewall blocks the storage host GitHub serves logs from.

To turn it on: `pnpm install`, start Claude Code, approve `mcp-dev` when asked, and check `/mcp`.

### GitHub setup for the agent workflows
Not needed to run the app; this is what the workflows in GitHub rely on (details in the [plan](docs/_project-plan.md)):
- Environment `claude`, limited to `main`: secret `CLAUDE_CODE_OAUTH_TOKEN`, from `claude setup-token`.
- New GitHub App (Contents, Pull requests and Issues: read and write; no Workflows), installed on this repo only. Created via "Settings -> Developer settings -> New app"
- Environment `publish`, limited to `main`: the App's private key as secret `APP_PRIVATE_KEY`, and its Client ID as variable `APP_CLIENT_ID`.
- Environment `coderabbit`, limited to `main`, with you as required reviewer and "Prevent self-review" off: secret `CODERABBIT_REQUEST_TOKEN`, your fine-grained token for this repo only, Pull requests read and write. CodeRabbit ignores requests from the App. Each CodeRabbit review waits for your approval.
- Repository variable `APP_BOT_LOGIN`: the App's slug, from its URL (`github.com/apps/<slug>`), plus `[bot]`.
- CodeRabbit installed, with a review seat assigned to the App's bot (it skips PRs opened by a bot without one), and the rulesets on `main`.

## Decisions
- Compose runs Postgres only; `pnpm dev` runs the apps and services
- Commits follow Conventional Commits
- One-time setup rules (ports from env, Vite `strictPort`, `/graphql` proxy) live in the scaffold issue, not in AGENTS.md
- Five tables: `customers`, `events`, `audiences`, `sync_runs`, `sync_batches`. `pnpm db:seed` reloads 10,000 customers and 90,000 events; event dates are relative to the day it runs
- Tests that need Postgres are named `*.db.test.ts` and run with `pnpm test:db`, after `pnpm db:migrate`. `pnpm test` stays database-free

## Core packages (checked 2026-11-08)

Installed versions are pinned in `package.json` files and `pnpm-lock.yaml`; this table is the overview.

| Package | Version | What it does | Why this one |
|---|---|---|---|
| Node.js | 26 (LTS) | Runtime for the API, services and tooling | Runs TypeScript directly (type stripping) and loads `.env` itself, so no tsx or dotenv |
| pnpm | 12 | Installs dependencies; workspaces link the packages together | Strict (no undeclared deps), fast, built-in monorepo support. |
| Turborepo | 2.x | Runs scripts (test, lint, build) across all packages | Runs in dependency order and in parallel, and skips packages that didn't change |
| TypeScript | 7 | Language and type checker | New native compiler, about 10x faster type checks |
| React + Vite | Vite 8 | UI library + dev server and bundler | Standard choice; Vite 8 builds with Rolldown (Rust), much faster builds |
| TanStack Query | 5 | Fetches and caches server data in the UI | Handles caching, refetching and pagination so the UI code stays small |
| React Router | 8 | Pages and navigation in the web app | The standard React router. Used in data-router mode; TanStack Query still does the data fetching |
| Tailwind CSS | 4 | Styling | Utility classes next to the markup, no separate stylesheets; official Vite plugin |
| Base UI | 1 | Unstyled, accessible components: the country combobox and the confirmation dialog | Keyboard and screen-reader behaviour built in, styled with Tailwind; from the Radix and MUI teams |
| Testing Library + jsdom | 16 / 31 | Component tests in Vitest | Tests what the user sees and does, not component internals |
| i18n-iso-countries | 7 | English country names in the API | Looks names up by 3-letter ISO code; the runtime's `Intl` only knows 2-letter codes |
| graphql (graphql-js) | 17 | GraphQL reference implementation used by Yoga and codegen | Required peer of both; current major |
| GraphQL Yoga | 6 | GraphQL server for the API | Light, built on the standard Fetch API, same team as GraphQL Code Generator |
| GraphQL Code Generator | CLI 8, plugins 7 | Generates resolver types for the API and typed queries for the UI | API and UI share one typed contract; CI checks it's up to date. The UI calls the API with a small `fetch` wrapper inside TanStack Query, no extra GraphQL client |
| DataLoader | not installed yet | Batches database lookups in resolvers | Avoids one query per row (the N+1 problem). Added with the first resolver that reads the database |
| Drizzle ORM + drizzle-kit | 0.45 / 0.31 (stable) | Database queries + SQL migrations | SQL-first, good for dynamic filters; schema in TypeScript; reviewable SQL migrations. Upgrade to 1.0 once it's stable |
| node-postgres (pg) | 8 | Postgres driver for Drizzle | The standard Node driver; drizzle-kit uses it too |
| PostgreSQL | 18 via Docker | Database | Standard; runs locally and in CI at no cost |
| Vitest | 5 | Unit and integration tests | Fast, Vite-native. Each package has its own config |
| Playwright | 1.65 | End-to-end tests and screenshots | Agents use screenshots to check UI changes |
| Oxlint (+ tsgolint) | 1.x / 7 | Linting, including type-aware rules | Works with TypeScript 7 (typescript-eslint doesn't yet); much faster than ESLint |
| Oxfmt | 0.77 (beta) | Code formatting | Prettier-compatible output, much faster. Prettier is the fallback if it causes trouble |