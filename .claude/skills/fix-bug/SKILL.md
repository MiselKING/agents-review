---
name: fix-bug
description: Fix a reported bug test-first. Writes a test that reproduces the bug and shows it failing, locks the test files, then fixes the code until the test passes. Use when fixing a bug from an issue or a bug report.
---

# Fix a bug

## Steps

1. **Understand the bug.** Read the steps to reproduce and the expected behavior. If the expected behavior isn't clear, ask.
2. **Write a test that reproduces it.** Follow the `write-tests` skill to pick the kind of test and the file. Use only code that already exists, so the test fails because of the bug and not because of a missing import.
3. **See it fail.** Run that one file with the command from `write-tests`, and show the output. It must fail on an assertion that shows the bug. A compile error, an import error or "No test files found" doesn't count: fix the test and run it again. Then run `pnpm lint` and fix what it reports in the test, since the lock stops edits to it. If that changed the test, run it again: it must still fail on the same assertion.
4. **Lock the tests.** Write the output of `git branch --show-current` into `.test-lock` in the repo root, with the Write tool. While the lock exists, a hook refuses edits to test files, test helpers, test configs, the `package.json` and `turbo.json` files whose scripts run the tests, and the lock itself.
5. **Fix the code** until the new test passes. Don't change the new test.
6. **Run all tests:** `pnpm test`, and `pnpm test:db` if a database test is involved.
7. **If an old test fails, find out why before you change anything:**
   - It expects something that the issue or the repo's docs say is wrong: the test is out of date. `rm .test-lock`, update what it expects so it matches that text, keep every check it had, and write the lock again as in step 4. Change nothing else while the lock is off, the new test least of all. Note the test and the sentence for the PR.
   - Nothing written says what it expects is wrong: your fix broke it. Fix the code. If another fix solves the bug and keeps the test green, use that one.
   - You can't tell: don't change the test. Finish everything else, leave it failing, and explain in your reply what it checks and why you're unsure.
8. If the new test itself turns out to be wrong, or the fix needs a locked file that isn't a test, such as a dependency in `package.json`, stop and explain. Never remove the lock for anything else.
9. **Unlock:** `rm .test-lock`.
10. **Finish** with the definition of done in AGENTS.md. Commit messages for the fix use the `fix` type: `fix(<package>): <what was wrong>`.

## In GitHub Actions

Runs there can't run commands, and hooks are off. Still write the test before the fix, and skip the lock. In your reply, name the test that reproduces the bug and say why it fails without the fix.
