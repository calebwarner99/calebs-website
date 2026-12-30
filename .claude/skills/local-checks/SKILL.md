---
name: local-checks
description: Run the Site's local checks before a pull request - the check script and the browser review. Use when code changed and something could have broken, or when asked to run the local checks.
---

Run the checks the change needs, from the repo root. Judge by `git diff main...HEAD` plus uncommitted changes. Both apply when asked to run everything. Static or tooling-only changes can need none: say so.

1. **Script**, when code changed: `node scripts/local-checks.mjs`. It runs the hook tests, lockfile checks, formatting check, E2E type check, UI build, tests, mutation tests, E2E tests (also on the production build), the Docker image build and SonarQube, and ends in PASS or FAIL. Run it in the background: it takes a few minutes, far longer on a first run, and stops a check that hangs. A failed check's log is in `.local-checks/`. It leaves SonarQube running. If it skips Sonar for lack of `SONAR_TOKEN`, point to the Sonar section of `README.md`. Do not create the token or change the Sonar password yourself.
2. **Browser review**, when behavior a visitor can see may have changed. It needs the Site on the test database, with the UI on `:4201` and the backend on `:8081`. If they are not running, run `.\dev.cmd test` with PowerShell in the background and wait for both. Use the `browser-reviewer` agent, telling it what changed. Then stop the background task, if you started it: that stops the backend and UI too. Not at the same time as the script: its E2E tests need the same ports. Never use plain `dev.cmd`, `:4200` or `:8080`: they are the personal database's.

Finish with what ran, what it found, and what was skipped and why. Put the same in the pull request description.
