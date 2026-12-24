---
name: local-checks
description: Run the Site's local checks before a pull request - the check script and the browser review. Use when code changed and something could have broken, or when asked to run the local checks.
---

Run the checks the change needs, from the repo root. Judge by `git diff main...HEAD` plus uncommitted changes. Both apply when asked to run everything. Static or tooling-only changes can need none: say so.

1. **Script**, when code changed: `node scripts/local-checks.mjs`. It runs the lockfile checks, formatting check, E2E type check, UI build, tests, mutation tests, E2E tests, the Docker image build and SonarQube, and ends in PASS or FAIL. Run it in the background: it takes a few minutes, far longer on a first run, and stops a check that hangs. A failed check's log is in `.local-checks/`. It leaves SonarQube running. If it skips Sonar for lack of `SONAR_TOKEN`, point to the Sonar section of `README.md`. Do not create the token or change the Sonar password yourself.
2. **Browser review**, when behavior a visitor can see may have changed. It needs the UI on `:4200` and the backend on `:8080`: start whichever is not running (commands in `CLAUDE.md`), use the `browser-reviewer` agent, telling it what changed, then stop only what you started.

Finish with what ran, what it found, and what was skipped and why. Put the same in the pull request description.
