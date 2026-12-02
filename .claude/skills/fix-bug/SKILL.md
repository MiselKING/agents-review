---
name: fix-bug
description: Fix a reported bug test-first. Writes a test that reproduces the bug and shows it failing, locks the test files, then fixes the code until the test passes. Use when fixing a bug from an issue or a bug report.
---

# Fix a bug

## Steps

1. **Understand the bug.** Read the steps to reproduce and the expected behavior. If the expected behavior isn't clear, ask.
2. **Note what already fails.** Your test commands are `pnpm test`, plus `pnpm test:db` if the bug touches the database, plus `pnpm test:e2e` if it touches `apps/web` or the API. Run them before you change anything, and write down every test that fails and how: which assertion and which message. If a command can't run, say so in your reply, and treat every failure after your fix as "can't tell" in step 7.
3. **Write a test that reproduces it.** Follow the `write-tests` skill to pick the kind of test and the file. Use only code that already exists, so the test fails because of the bug and not because of a missing import.
4. **See it fail.** Run that one file with the command from `write-tests`, and show the output. It must fail on an assertion that shows the bug. A compile error, an import error or "No test files found" doesn't count: fix the test and run it again. Then run `pnpm lint` and fix what it reports in the test, since the lock stops edits to it. If that changed the test, run it again: it must still fail on the same assertion.
5. **Lock the tests.** Write the output of `git branch --show-current` into `.test-lock` in the repo root, with the Write tool. While the lock exists, a hook refuses edits to test files, test helpers, test configs, the `package.json` and `turbo.json` files whose scripts run the tests, and the lock itself.
6. **Fix the code** until the new test passes. Don't change the new test.
7. **Run your test commands again,** and compare with step 2.
   - A test that failed in step 2 the same way (same assertion, same message): your fix didn't cause it. Leave it, and mention it.
   - A test that passed in step 2, or now fails a different way: run it once more. If it passes now, it's flaky: mention it, don't change it. If it still fails, find out why:
     - **Out of date:** the issue says what it expects is wrong (or the repo's docs say so, if the issue doesn't). `rm .test-lock`, update what it expects, keep every check, and change nothing else. If the docs describe the old behavior, update them too. Write the lock again as in step 5. Note the test and the sentence.
     - **Broken by your fix:** nothing written says what it expects is wrong. Fix the code. If another fix solves the bug and keeps the test green, use that one.
     - **Can't tell:** don't change the test. Leave it failing, finish everything else, and explain.
   - After any change in this step, run step 7 again.
8. If the new test itself is wrong, or the fix needs a locked file that isn't a test, such as a dependency in `package.json`, stop and explain. Never remove the lock for anything else.
9. **Unlock:** `rm .test-lock`.
10. **Finish** with the definition of done in AGENTS.md. In the PR or your reply, list the tests you updated, each with its sentence, and the tests you left failing, each with the reason. Commit messages for the fix use the `fix` type: `fix(<package>): <what was wrong>`.

## In GitHub Actions

Runs there can't run commands, and hooks are off. Still write the test before the fix, and skip the lock and the test runs. In your reply, name the test that reproduces the bug and say why it fails without the fix. CI runs the tests afterwards.
