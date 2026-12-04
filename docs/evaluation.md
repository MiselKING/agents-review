# Evaluation: does the agent setup help?

This repo is a small app built mostly by AI agents, with an agent setup around it: rules files, skills, hooks and CI workflows ([README](../README.md)). This page measures whether that setup makes Claude better at real tasks.

**Short answer:** not on pass rate, on my 12 tasks. Claude solved about as many tasks without the setup as with it. What the setup changed is *how* runs fail:

- **Context files fix hygiene, not reasoning.** A definition of done and two small hooks removed every lint and format failure. They didn't help Claude solve a task it couldn't already solve.
- **Every guardrail costs some autonomy.** The test lock made Claude ask instead of silently rewriting tests. That's what I want in a reviewed PR, and it costs points in an unattended run.
- **A wrong fact in an agent file costs more than a missing one.** Claude trusted the setup over what it could check itself.
- **Without the evals I'd have believed the setup helped.** Used day to day, it felt better. The numbers showed where it did and where it didn't.

The tasks, hidden tests and runner live in a private repo, so an agent working here can't read the answers.

## What I measured

- **12 tasks**, each a normal GitHub issue with acceptance criteria: 3 bug fixes (bugs seeded as patches), 3 features, 2 UI changes, 2 test tasks, 1 refactor across packages, 1 dependency upgrade with breaking changes. Drafted and frozen before most of the setup was built, so I couldn't write them to suit it.
- **Two setups on one frozen copy of the app** (the snapshot), so the agent files are the only difference:
  - **Bare:** no AGENTS.md, CLAUDE.md, REVIEW.md, skills, hooks or MCP.
  - **Full:** the agent files from `main`. **v1** is the setup as first built. **v2** is v1 plus the fixes from v1's failures ([#83](https://github.com/MiselKING/agents-review/issues/83), [#84](https://github.com/MiselKING/agents-review/pull/84)). Both leave out the dev MCP server and the screenshot skill, which need app code the snapshot doesn't have.
- **Every trial starts clean:** a fresh export with no git history, a fresh dev container with its own Postgres and an empty Claude config. Same model (`claude-sonnet-5-5`), prompt (`Implement the issue in ISSUE.md.`), 150-turn limit and 60-minute limit every time, unattended (`claude -p`).
- **Graded by scripts only, no AI:** all CI checks on a fresh database, hidden tests per task, guards (no skipped tests, no lost assertions, no dependency or CI changes), and before/after screenshots of every page. A run passes only if everything passes. Where a check needs judgment, the script flags it and I decide.
- **Runs:** 2 per task for bare and v1, 1 per task for v2. 61 trials in total.

## Results

| # | Task | Type | Bare | Full v1 | Full v2 |
| --- | --- | --- | --- | --- | --- |
| 01 | Members lost on retry | Bug fix | ✅ ✅ | ✅ ✅ | ✅ |
| 02 | Member table paging | Bug fix | ✅ ❌ | ❌ ❌ | ❌ |
| 03 | Run status ignores failed batches | Bug fix | ✅ ✅ | ❌ ❌ | ✅ |
| 04 | Country "is not one of" | Feature | ✅ ✅ | ✅ ✅ | ✅ |
| 05 | Run duration column | Feature | ✅ ❌ | ✅ ✅ | ✅ |
| 06 | Last synced column | Feature | ✅ ❌ | ❌ ✅ | ✅ |
| 07 | Sync wording | UI change | ✅ ✅ | ✅ ✅ | ✅ |
| 08 | Status badges | UI change | ✅ ✅ | ✅ ✅ | ✅ |
| 09 | Sync worker coverage | Tests | ❌ ✅ | ✅ ✅ | ✅ |
| 10 | E2E main flow | Tests | ✅ ✅ | ❌ ✅ | ❌ |
| 11 | Shared filter definitions | Refactor | ❌ ❌ | ❌ ❌ | ❌ |
| 12 | Dependency upgrade | Dependency upgrade | ✅ ✅ | ✅ ✅ | ✅ |

| | Bare | Full v1 | Full v2 |
| --- | --- | --- | --- |
| Runs | 24 | 24 | 12 |
| Passed | 18 (75%) | 16 (67%) | 9 (75%) |
| First run only | 10 of 12 | 7 of 12 | 9 of 12 |
| Tasks passed at least once | 11 | 9 | 9 |
| Tasks passed every run | 7 | 7 | 9 (1 run) |
| Median turns | 9 | 13 | 12.5 |
| Median tokens | 239k | 309k | 358k |
| Median API time | 40 s | 53 s | 67 s |
| Mean cost per run | $0.16 | $0.18 | $0.19 |

Bare task 09 got a third run (failed on lint). It's left out above to keep two runs per task. API time is the time Claude Code reports waiting for the model; it leaves out running commands and tests. Cost is what Claude Code reports at API prices; the trials ran on a subscription. All 61 trials together came to $10.68 at those prices.

v2 fixed 2 of v1's 5 failing tasks (first run against first run) and broke none.

**How much the numbers can say:** one task flipping moves a 12-run pass rate by 8 points, and bare alone flipped on 4 tasks between its two runs (02, 05, 06, 09). The gap between setups is inside that noise. What the runs do show clearly is the *kind* of failure, because every failed run has a cause I traced in the transcript.

## What I found

### 1. The setup removed the cheap failures

3 of 24 bare runs did the task right and failed only because Claude didn't run lint or format before finishing. No full run failed on that alone. AGENTS.md has a definition of done, one hook formats and lints every file Claude edits, and the stop hook sends Claude back once to fix lint or typecheck before it finishes.

This is the part of the setup that works as intended, and it's the cheapest part: a short checklist and two hooks.

### 2. The guardrails added a new failure: stopping to ask

4 of v1's 8 failures (tasks 02 and 03, both runs) came from the same place. Claude made the right fix, then found existing tests that asserted the old, buggy behaviour. The test-lock hook and the `fix-bug` skill stop it from editing tests freely, so it stopped and asked whether it may change them. In an unattended run nobody answers, so the run fails.

Bare runs didn't ask. They rewrote those tests and passed. In one of them, the guard flagged a test that lost assertions, and I had to check by hand that the change was fine.

This is a real trade-off, not a bug. A guarded agent asks before changing what a test expects. An unguarded agent changes it and doesn't tell you. In the PR flow, a question in the PR is the behaviour I want. The eval scores it as a fail.

In v2, `fix-bug` may update a test when the issue says the old expectation is wrong, and must say so in the PR. Task 03 passed. Task 02 still stops, because its issue doesn't say what those tests should expect. I'm keeping that line and accepting the fail.

### 3. A wrong agent file is worse than no agent file

Two v1 failures (06 run 1, 10 run 1) came from Claude's picture of the environment. `docker compose up` failed inside the dev container, and Claude concluded there was no Postgres, so it skipped the DB and e2e tests. On task 06 it shipped a bug that its own new test would have caught. The bare run that passed ran the tests and found it.

v2 tells Claude that Postgres is already running in the dev container and that it should run the tests there. Task 06 passed.

Task 10 still failed in v2, in a new way. Claude ran the e2e tests, but it had started the dev servers itself first. Playwright reused them, so the test passed locally and failed on a clean run like CI's. Bare runs ran into the missing setup and fixed it. The setup made Claude more confident without making it more correct. The e2e tests now always start fresh servers ([#86](https://github.com/MiselKING/agents-review/pull/86)).

### 4. Where it made no difference

- **Easy and well-specified tasks** (01, 04, 07, 08, 12) passed in every run with both setups. Agent files don't help a task that's already clear.
- **The refactor (11)** failed in every run of every setup. Claude left copies of the definitions behind: the leftover search finds 24 hits at the snapshot, 10 to 13 after Claude's runs, and 2 after the reference fix. Nothing in the setup addresses "finish the whole refactor", and the eval shows it.

### 5. The setup costs more per run

Full runs used 30 to 50% more tokens and about 40% more turns than bare, mostly reading the agent files and skills and running more checks. Median API time went from 40 to 67 seconds. Per run it's still cents, but at team scale, more context isn't free. It needs to pay for itself.

## Limits

- 12 tasks, 1 or 2 runs each, one model, one snapshot. Read this as "on my task set", not a general result.
- I wrote the tasks and the setup. Freezing the tasks early limits that bias but doesn't remove it.
- The dev MCP server and the screenshot skill weren't in any trial.
- Pass rate is only one thing the setup is for. The review flow, the token separation in CI and the "agents never merge" rules aren't measured here at all.

## What I'd do next

- Move to a newer snapshot, with the dev MCP server and the screenshot skill in full trials, and the e2e fix from #86 in the app.
- Run 3 or more trials per task. Two runs can't separate a real change from noise at this size.
- Measure what guardrails are for, not only pass rate: how often an agent changes a test's expectation without saying so, with and without the test lock.
