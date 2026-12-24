---
name: local-checks
description: Run the Site's local checks before a pull request - mutation tests, SonarQube and the browser review. Use when code changed and something could have broken, or when asked to run the local checks.
---

Run the checks the change needs, from the repo root. Judge by `git diff main...HEAD` plus uncommitted changes. All three apply when asked to run everything. Static or tooling-only changes can need none: say so.

1. **Mutation tests**, when `backend/core` or its tests changed. In `backend/`: `mvn -B -pl core test-compile org.pitest:pitest-maven:mutationCoverage`. Report the surviving mutants; the detail is in `backend/core/target/pit-reports/`.
2. **SonarQube**, when backend or UI code changed: `node scripts/sonar.mjs`, then `docker compose stop sonarqube`. It needs `SONAR_TOKEN` in `.env`; without it, say the check was skipped and point to the Sonar section of `README.md`. Do not create the token or change the Sonar password yourself.
3. **Browser review**, when behavior a visitor can see may have changed. It needs the UI on `:4200` and the backend on `:8080`: start whichever is not running (commands in `CLAUDE.md`), use the `browser-reviewer` agent, telling it what changed, then stop only what you started.

Finish with what ran, what it found, and what was skipped and why. Put the same in the pull request description.
