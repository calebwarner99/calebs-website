# calebs-website

Personal site hosting several applets behind one navbar: Finance Review, Vehicle Report, Punsite, Workout Timer. See `GLOSSARY.md` for terms.

## Tech stack

| Part | Tech | Hosting |
|---|---|---|
| `ui/` | Angular 22, static SPA | Cloudflare Workers (static assets) |
| `backend/` | Java 25, Spring Boot 4.2, Maven multi-module | Render (Docker) |
| Database | PostgreSQL | Neon (prod), Docker (local) |

| Area | Tech |
|---|---|
| UI language | TypeScript 6, RxJS 7 |
| UI look and feel | Bulma, SCSS |
| UI test and format | Vitest, jsdom, Prettier |
| UI packages | npm 12, Node 26 |
| Backend starters | Spring Web MVC, Validation, Actuator |
| Backend tests | Spring Boot test starters |
| Containers | Docker, Eclipse Temurin 25 images, PostgreSQL 18 (local) |
| DNS | Cloudflare |
| Saved data | PostgreSQL, not browser `localStorage` |
| Sign-in | Google only, through Spring Security (not added yet) |

### Bulma

Load only the parts in use; do not import `bulma.min.css`. Add a line to `ui/src/styles.scss` for each new part:

```scss
// set colors and fonts here
@use "bulma/sass/utilities" with (
  $primary: #00695c // example color
);
@use "bulma/sass/utilities/css-variables" as cv;
@use "bulma/sass/themes/light";
@use "bulma/sass/themes/dark";
@use "bulma/sass/themes/setup";

// one line per part in use
@forward "bulma/sass/base";
@forward "bulma/sass/elements/button";
@forward "bulma/sass/elements/title";
@forward "bulma/sass/components/navbar";
@forward "bulma/sass/grid/columns";
@forward "bulma/sass/form";

// required: gives CSS variables their values. Light holds the base values, dark overrides the colors.
// Importing all themes instead triples the CSS.
:root {
  @include light.light-theme;
  @include dark.dark-theme;
  @include setup.setup-theme;
}
```

### Excel export (Finance Review)

Install `xlsx` when Excel export is built, not before. The npm registry stops at 0.18.5, so install from the SheetJS CDN, in `ui/`:

```sh
npm i --save https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
```

## Setup

Needs JDK 25, Maven 3.10, Node 26, Docker.

```sh
(cd ui && npm install)
cp .env.example .env   # repo root; fill in values
```

## Run

On Windows, from the repo root:

| | `.\dev.cmd` | `.\dev.cmd test` |
|---|---|---|
| Database | Personal: your real data | Test: fake data |
| Defined in | `docker-compose.yml`, login from `.env` | `docker-compose.test.yml`, fixed login, needs no `.env` |
| Database port | 5432 | 5433 |
| Data | Kept in a Docker volume | In memory. Every start is an empty database |
| UI | http://localhost:4200 | http://localhost:4201 |
| Backend | http://localhost:8080 | http://localhost:8081 |
| Used by | You | You, the E2E tests and AI agents |

Both run the Site in local mode, open the UI and start Docker Desktop if needed. They can run at the same time, but `dev.cmd test` and the E2E tests share ports, so run one of those at a time.
The backend opens in its own window; press Ctrl+C in each window to stop. Then stop the database with `docker compose stop postgres` or `docker compose -p calebs-website-test -f docker-compose.test.yml down`.

### Local mode

Local mode is for saving private data on your own machine, with no sign-in ([why](docs/adr/0002-local-mode-for-private-data.md)). It is off unless `APP_LOCAL_MODE` is `true`, which `dev.cmd` sets. Never set it on the public Site.

| | Off (public Site) | On |
|---|---|---|
| Local-only endpoints (`@LocalOnly`) | 404 | Work |
| User | None created | One, created at startup |
| Backend listens on | Every network address | This machine only |
| Requests from another website, including links and images | Run, but browsers hide the response | Rejected (403) |
| Requests with a `Host` other than this machine | Accepted | Rejected (403) |
| Database on another machine | Accepted | Backend refuses to start |

The UI does not ask the backend which mode it is in: `savingAvailable` in `ui/src/environments/` is on for development and E2E, and off for production.

### Keeping AI agents out of the personal database

Claude Code is told in `CLAUDE.md` to use only the test database. Two safeguards back that up: `dev.cmd` without `test` stops when `CLAUDECODE` is set, and a hook (`.claude/hooks/personal-data-guard.mjs`, needs Node) blocks commands and tool calls aimed at the personal database, its ports (5432, 8080, 4200) or the folder in `BACKUP_DIR`. They prevent accidents. They are not a lock: a script that connects by itself gets past them.

### By hand

This is what `dev.cmd` does, on the personal database:

```sh
docker compose up -d --wait postgres  # the backend reads .env itself

cd backend
mvn -B install -DskipTests            # needed so app can resolve sibling modules
APP_LOCAL_MODE=true mvn -pl app spring-boot:run   # http://localhost:8080/actuator/health

# second terminal, from repo root
cd ui
npm start                             # http://localhost:4200
```

For the test database, start `docker-compose.test.yml` instead and give the backend the settings listed in `dev.cmd`.

Rerun `mvn -B install -DskipTests` after changing `api`, `core` or `infra`.

The backend needs PostgreSQL to start. Flyway creates and seeds the tables on startup.

| Env var | Meaning |
|---|---|
| `APP_LOCAL_MODE` | `true` turns on local mode. Default `false` |
| `APP_LOCAL_UI_ORIGIN` | The one origin allowed in local mode. Default `http://localhost:4200` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Personal database name and login (required without the last row) |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Default `localhost` and `5432` |
| `SPRING_DATASOURCE_URL`, `_USERNAME`, `_PASSWORD` | Override the above, e.g. for a hosted database that needs URL options |

## Add a Workout

There is no create screen yet. Run SQL like this, for example in `docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`. Positions set the order of the Exercises, and durations are in seconds. A Workout needs at least one Exercise, so add both in one statement:

```sql
WITH new_workout AS (
    INSERT INTO workout (name) VALUES ('Legs') RETURNING id
)
INSERT INTO exercise (workout_id, position, name, duration_seconds)
SELECT new_workout.id, e.position, e.name, e.duration_seconds
FROM new_workout, (VALUES
    (0, 'Squat', 30),
    (1, 'Rest', 10),
    (2, 'Lunge', 45)
) AS e (position, name, duration_seconds);
```

## Build and test

Backend tests need Docker: they run against a temporary PostgreSQL container.

```sh
(cd backend && mvn -B verify)
(cd ui && npx ng build && npx ng test --watch=false)
```

Coverage is reported, with no minimum:

```sh
(cd backend && mvn -B verify)                        # backend/app/target/site/jacoco-aggregate/index.html
(cd ui && npx ng test --watch=false --coverage)      # ui/coverage/ui/index.html
```

The backend report covers all modules together, so the tests in `app` count toward `core` and `infra`.

Mutation tests check that the `core` tests fail when the code is wrong. Run them on demand, in `backend/`; the report is in `backend/core/target/pit-reports/`:

```sh
mvn -B -pl core test-compile org.pitest:pitest-maven:mutationCoverage
```

### Sonar

SonarQube Community Build runs locally only, in Docker. First time: run `docker compose --profile sonar up -d sonarqube`, open http://localhost:9000, log in as `admin` / `admin` and set a new password. Create a token of type User under My Account > Security, and put it in `.env` as `SONAR_TOKEN`.

Then analyze the backend and UI, with their coverage, and list the open issues:

```sh
node scripts/sonar.mjs
docker compose stop sonarqube            # when done; idle, it holds a few GB of memory
```

It needs the UI's packages installed. Note that `docker compose down -v` would also delete the personal database.

End-to-end tests run in Chromium against the test database, which they empty first, and their own backend (`:8081`) and UI dev server (`:4201`). The personal database and the Site running on it can stay up and are never what gets tested. They need Docker, and `dev.cmd test` must not be running. In `e2e/`:

```sh
npm ci
npx playwright install chromium   # first time, and after updating Playwright
npx tsc                           # type check: Playwright does not do it
npx playwright test
```

A failed run keeps a report: `npx playwright show-report`.

The `browser-reviewer` agent (`.claude/agents/`) tries a change in a headless browser through Playwright MCP and reports console errors, network errors and broken behavior without editing. With `dev.cmd test` running, ask Claude Code to use it, or from the repo root:

```sh
claude --agent browser-reviewer -p "Review the current change" --allowedTools "mcp__playwright__*" "Bash(git *)" "Bash(curl *)"
```

Install its browser first, and again after updating the version in the agent file: `npx @playwright/mcp@0.0.88 install-browser chrome-for-testing`.

### Local checks

`node scripts/local-checks.mjs` runs the hook tests, lockfile checks, formatting check, E2E type check, UI build, tests, mutation tests, E2E tests, Docker image build and Sonar, and ends in PASS or FAIL. It needs what each of those needs, above and below. A check that hangs is stopped and fails. In Claude Code, `/local-checks` runs the script and the browser review, as the change needs. A hook (`.claude/settings.json`, needs Node) stops the first `gh pr create` for each commit as a reminder; running it again goes through.

## Deploy

Merging to `main` deploys both the backend and the UI.

**Backend (Render).** A Web Service that builds the Docker image from this repo.

| Setting | Value |
|---|---|
| Root Directory | empty |
| Dockerfile Path | `backend/app/Dockerfile` |
| Docker Build Context Directory | `backend` |
| Health Check Path | `/actuator/health` |

Set these environment variables from the Neon connection details (use the direct, unpooled host):

- `SPRING_DATASOURCE_URL`: `jdbc:postgresql://<host>/<database>?sslmode=require`
- `SPRING_DATASOURCE_USERNAME`
- `SPRING_DATASOURCE_PASSWORD`

Leave `APP_LOCAL_MODE` unset. The backend listens on `PORT` (default 8080) and fails to start without a database.
A free instance sleeps after 15 minutes without traffic, so the next request is slow.
The UI calls `/actuator/health` on every visit to wake it early, and retries reads while it starts.

**UI (Cloudflare Workers).** Root directory `ui`, build command `npx ng build`, deploy command `npx wrangler deploy`, preview builds off.
`ui/wrangler.jsonc` sets the output directory and handles deep links.

**DNS (Cloudflare).** `calebwarner.xyz` is the Worker's custom domain. `api.calebwarner.xyz` is a DNS-only `CNAME` to the Render service, also added as a custom domain in Render.
