# calebs-website

Angular UI (`ui/`) + Spring Boot backend (`backend/`, Maven). See `README.md`.

Use the terms in the glossary, and notify the user if you suspect they use the wrong word:

@GLOSSARY.md

## Tech stack

- UI: Angular 22 (static SPA), TypeScript 6, RxJS 7, SCSS. npm 12, Node 26.
- UI look and feel: Bulma. Use it for layout and components; no other CSS framework.
- Bulma Sass: `@use`/`@forward` only the parts in use (see `README.md`); do not import `bulma.min.css`.
- PDF (Vehicle Report): `pdfmake`, loaded only when a Report is generated. Only `vehicle/report-pdf.ts` may import `report-document.ts`, lazily.
- Excel (Finance Review): `xlsx` and `jszip`, loaded only when exporting. The import (`excel-reader.ts`) uses neither: SheetJS has no limit on what a file unpacks to, and changes `\r\n` in text. Only `finance/review-excel.ts` may import `excel-document.ts` and `excel-reader.ts`, lazily. `finance/excel-format.ts` describes the file: a change to it needs a new format version. Install `xlsx` from the SheetJS CDN, not the npm registry (see `README.md`).
- Saved data goes in PostgreSQL, not browser `localStorage`.
- Sign-in: Google only, through Spring Security (`docs/adr/0003-google-sign-in-only.md`). Not added yet.
- UI test and format: Vitest, jsdom, Prettier.
- Backend: Java 25, Spring Boot 4.2 (Web MVC, Validation, Actuator), Maven 3.10 multi-module. Tests: Spring Boot test starters.
- Database: PostgreSQL. Neon (prod), Docker `postgres:18` (local). Flyway owns the schema; `JdbcClient` SQL reads and writes every table that can hold a user's data, naming the user; Spring Data JDBC repositories are for the others, of which there are none yet (`docs/adr/0001-spring-data-jdbc.md`).
- Hosting: Cloudflare Workers with static assets (UI, `ui/wrangler.jsonc`), Render with Docker (backend, Eclipse Temurin 25), Cloudflare DNS.

## Commands

- Backend test/build: `mvn -B verify` (in `backend/`)
- Mutation tests: `mvn -B -pl core test-compile org.pitest:pitest-maven:mutationCoverage` (in `backend/`)
- Run the Site: `dev.cmd test` (test database, UI `:4201`, backend `:8081`). Plain `dev.cmd` is for the maintainer only
- UI: `npx ng build`, `npx ng test --watch=false` (in `ui/`)
- E2E: `npx playwright test` (in `e2e/`)
- Production build, saving off: `npx playwright test --config playwright.production.config.ts` (in `e2e/`)
- Sonar: `node scripts/sonar.mjs` (needs `SONAR_TOKEN` in `.env`: see `README.md`)
- Backup and restore tests: `node --test "scripts/backups/*.test.mjs"` (needs Docker; own containers and throwaway keys)
- All local checks: `node scripts/local-checks.mjs`
- Image: `docker build -f backend/app/Dockerfile backend/`
- Test DB: `docker compose -p calebs-website-test -f docker-compose.test.yml up -d --wait`
- Hook tests: `node --test ".claude/hooks/*.test.mjs"`

## Personal database

`dev.cmd` runs the Site on the personal database, which holds the maintainer's real private data. AI agents must never read, change, start, stop or connect to:

- the personal database: the `postgres` service and volume in `docker-compose.yml`, port 5432
- the Site running on it: `:4200` and `:8080`
- the backup folder: `BACKUP_DIR`

Use `dev.cmd test` and `docker-compose.test.yml` (port 5433) instead, with fake data only. `dev.cmd`, `setup-backups.cmd` and `restore.cmd` refuse to run without `test` when `CLAUDECODE` is set, and a hook (`.claude/hooks/personal-data-guard.mjs`) blocks calls aimed at the above. Both are safeguards against accidents, not a lock: if something gets past them, this rule still holds. If the hook blocks something harmless, reword the command; do not work around the rule.

## Local checks

Before opening a pull request, when code changed and something could have broken, run the `local-checks` skill. You decide which checks apply; static or tooling-only changes can skip them. The PR description says which checks ran, or why none did. A hook stops the first `gh pr create` for each commit as a reminder.

## Module rules

- `app` -> `infra`, `core`, `api`. Composition root, controllers, wiring.
- `infra` -> `core`, `api`. DB repos, external clients.
- `core`: domain logic. No Spring, JPA or `infra`.
- `api`: DTOs and OpenAPI spec only. No logic, no Spring.
- `ui` talks to `app` over HTTP only.
- Applets are packages (`xyz.calebwarner.{punsite,workout,vehicle,finance}`), not modules. UI: one lazy route per applet under `ui/src/app/`.
- Endpoints that must exist only in local mode go in a controller marked `@LocalOnly`, with paths of its own. With local mode off they return 404.
- Private data refers to `site_user (id)`.
- Private data: `@LocalOnly` controllers get the user from `CurrentUser`, every query checks it, and another user's data returns 404. Text in requests is `@StorableText`, and names `@VisibleName`. Example: `VehicleProfileController`.
- No `/api` prefix or context path: `GET /punsite/puns/{id}`.
- Maven lives only under `backend/`. Versions are managed in `backend/pom.xml`.

## Coding standards

- UI: each component has its own directory, named after it, holding its `.ts`, `.html`, `.scss` and specs. A child component nests inside its parent's directory (`workout/workout-run/`). Standalone helper `.ts` files may sit beside the component that uses them (`workout/tones.ts`).
- UI: an Applet whose entries are lost on leaving calls `warnBeforeLeaving` and has `confirmLeaving` on its route (`ui/src/app/leave-warning.ts`).

## Env vars

- `PORT`: backend listen port. Set it for the backend only: `ng serve` uses it too
- `APP_LOCAL_MODE`: `true` turns on local mode. Off by default; set by `dev.cmd`, never on the public Site
- `APP_LOCAL_UI_ORIGIN`: the one origin allowed in local mode, default `http://localhost:4200`
- `BACKUP_DIR`: folder for encrypted backups of the personal database, read from `.env` by the backup scripts and the hook
- `APP_BACKUP_COMMAND`: what the backend runs for `POST /backups`, set by `dev.cmd` and `e2e/playwright.config.ts`
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`: personal database name and login. Local compose and the backend both read them from `.env`
- `POSTGRES_HOST`, `POSTGRES_PORT`: database address, default `localhost` and `5432`
- `SPRING_DATASOURCE_URL`, `_USERNAME`, `_PASSWORD`: override the above for a hosted database
- `SONAR_TOKEN`: user token for the local SonarQube, read from `.env` by `scripts/sonar.mjs`

## Git

Never commit to main, committing to a feature branch is okay

Branch names use hyphens only, never `/` (e.g. `feature-backend-wake-up`)

## Public content

This repo is public. ALWAYS keep anything remotely sensitive out of anything that goes public: GitHub issues, comments, PRs, commit messages and committed files. This includes:

- Absolute machine paths and local usernames.
- The owner's name (the domain and package names already contain it; don't add it anywhere else).
- Env var values, credentials, tokens, connection strings and private hosts.
- Email addresses and other personal details.

If unsure, leave it out or ask first.

## Agent skills

### Issue tracker

Specs and issues are GitHub Issues, managed with `gh`. External PRs are not a request surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.
