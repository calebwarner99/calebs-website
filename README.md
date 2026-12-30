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
| Excel (Finance Review) | Export: xlsx, and jszip for bold and wrapped text, loaded only then. Import: no library, as SheetJS has no limit on what a file unpacks to, and changes some line breaks |
| PDF (Vehicle Report) | pdfmake, and pdf-lib for Attachments, loaded only when a Report is generated. Its fonts, Roboto and Dancing Script, are served by the Site |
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

`xlsx` (SheetJS) comes from the SheetJS CDN, as the npm registry stops at 0.18.5. `ui/` and `e2e/` use the same version. To update it, in each of them, with the new version in both places:

```sh
npm i --save https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz   # --save-dev in e2e/
```

npm 12 refuses packages from a URL by default. The `.npmrc` in each folder allows them, only for what `package.json` itself lists. The lock file holds the checksum. `npm ci` now needs `cdn.sheetjs.com` to be reachable, also in CI and on Cloudflare.

## Setup

Needs JDK 25, Maven 3.10, Node 26, Docker.

```sh
(cd ui && npm install)
cp .env.example .env   # repo root; fill in values
```

Then [set up backups](#set-up-once), or [restore them on a new machine](#on-a-new-machine): `dev.cmd` does not start without. `dev.cmd test` needs neither, nor `.env`.

## Run

On Windows, from the repo root:

| | `.\dev.cmd` | `.\dev.cmd test` |
|---|---|---|
| Database | Personal: your real data | Test: fake data |
| Defined in | `docker-compose.yml`, login from `.env` | `docker-compose.test.yml`, fixed login, needs no `.env` |
| Database port | 5432 | 5433 |
| Data | Kept in a Docker volume | In memory. Every start is an empty database |
| Backup at start | Yes, or it does not start | No |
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

Private data saved so far: Reviews, CSV mappings, Vehicle profiles, and each user's own Workouts. Code for private data copies their shape: `@LocalOnly` controllers get the user from `CurrentUser`, and every query checks that user. Workouts are read at a public path, `/workout/workouts`, which returns only built-in ones with local mode off. They are saved at a local-only one, `/workout/my-workouts`.

The UI does not ask the backend which mode it is in: `savingAvailable` in `ui/src/environments/` is on for development and E2E, and off for production.

Finance Review works on the public Site too, but keeps Reviews only in the tab's memory: nothing is sent, and leaving loses them. In local mode it saves by itself about a second after a change, or when a field is left. Amounts travel as text, such as `"1234.50"`, because JavaScript's numbers can't hold every cent. An amount or name that is not valid is not saved: the one from before stays, and a new entry is left out until it has a name.

The Buckets Step imports spending from a CSV. The browser reads the file, which is never sent or stored in either mode: only the totals are kept once they are accepted. What was chosen for names that no Bucket has is remembered for each user, across Reviews, through `GET` and `PUT /finance/csv-mappings`. That `PUT` adds or replaces the mappings it is given, and keeps the others.

| | What the CSV import takes |
|---|---|
| Columns | Headers Amount, and Bucket or Category, in any case. A file with only one of the two is refused. With neither: columns 3 and 4, or 1 and 2 if there are fewer than four |
| Separator | Commas only. A file with semicolons or tabs is refused |
| Encoding | UTF-8, UTF-16 with a byte order mark, or else Windows-1252, as Excel saves "CSV (Comma delimited)" |
| Amounts | Such as `1234.5`, `$1,234.50`, `-$5`, `$-5` and `($5.00)`, which is negative. A row with anything else is skipped, and listed |
| Limits | 2 MB, 20,000 rows and 200 different names |

Summary exports the Review to `<today> Finances.xlsx`. The browser makes the file. In local mode it first finishes saving (for at most 5 seconds), then backs up (at most 10), and downloads the file whatever fails, with a warning that says what did. It also warns if the file could not be imported again, such as when it is over a limit below. The file holds what is on screen once that is done. For an amount or name that is not valid, it has the last valid one, and the warning says so.

| In the file | |
|---|---|
| Sheets | Net Worth, Budget, Checklist and Notes, each only if the Review has such Steps, and a hidden one with what an import needs |
| Amounts | Exact, shown in whole dollars. Excel holds 15 digits, which is enough for any amount that can be entered, but not always for a total |
| Long Notes | Go on in the next row after 32,767 characters, the most that fits in a cell. A name that long is cut off, with a warning |

`ui/src/app/finance/excel-format.ts` describes the layout. Any change to it needs a new format version there.

**New Review** also imports an exported file, which may have been changed in Excel since. The browser reads it, and shows a preview. Accept creates a new Review, and only that is sent, in local mode. The file is never sent, and no other Review changes.

| | What the Excel import takes |
|---|---|
| Files | `.xlsx` with the current format version, on the hidden sheet |
| Tables | Found by their headers, wherever they are on their sheet. They end at the first blank row: what is below is listed as not imported. Other columns and sheets are ignored, unless a column has the same header as one of the table’s. That is an error, as is anything else that could be read in two ways |
| Sheet names | Must stay as they are. A renamed or deleted sheet, or a missing table, is an error |
| Amounts | Exact numbers, or the saved result of a formula. Text, dates, percentages and fractions of a cent are errors that name the cell: nothing is rounded |
| Checklists and Notes | Titles come from their own sheets, so they can be renamed there. A new table or row adds a Step. A missing one is an error |
| Limits | 5 MB, 10 MB of the sheets it needs once unpacked, 200 Steps, and 2,000 Assets, Liabilities, Buckets and Checklist items |

### Backups

`dev.cmd` backs up the personal database every time, before the backend starts. If it can't, it says why and stops. In local mode the backend also backs up on `POST /backups`, which Finance Review calls on export.

Each backup is a new encrypted file named with its date and time, such as `2026-01-31_18-05-00.dump.asc`. Nothing ever deletes one. Delete old ones yourself if they take too much space. A file ending in `.partial` is from a backup that was cut off: it is useless and can go.

| | What it is for | Where it is |
|---|---|---|
| Public key | Creates backups. Cannot open them | `.backup-public-key.asc` in the repo folder, ignored by git. Out of the backup folder, so that nobody who can change that folder can swap it |
| Private key | Opens backups, together with the passphrase | `private-key.asc` in the backup folder. Keep it with the backups, and copy it along if you copy them elsewhere |
| Passphrase | Unlocks the private key. Asked for only to restore, or to put back the public key | In your password manager. Never on this machine |

**If you lose the passphrase or the private key, every backup is useless.** There is no way to recover or reset either.

#### Set up, once

The commands are for PowerShell, in the repo folder.

1. Choose a folder outside the repo and create it. A folder on another drive, or one that syncs to another place, also survives a broken disk.
2. In `.env`, set `BACKUP_DIR` to its full path, with `/` and no quotes: `BACKUP_DIR=C:/Backups/site`.
3. In your password manager, generate a long passphrase and save it.
4. Run `.\setup-backups.cmd` and paste the passphrase, twice. It does not show while you type. The first time, this can take a minute to download PostgreSQL. It ends with `Created the keys.`
5. Run `.\dev.cmd`. Look for the line `Backed up to ...` and check that the file is in the folder.
6. Check once that you can restore: stop the Site, then follow the next section with that file. It holds the data you already have.

On a machine that already used backups, or with a backup folder from another machine, see "On a new machine" instead.

#### Restore

This replaces the **whole** personal database, for every applet, with what it held at the time of the backup.

1. Stop the Site: press Ctrl+C in both of its windows. Close other database tools too. Restoring refuses to run while anything uses the database.
2. Run `.\restore.cmd 2026-01-31_18-05-00.dump.asc`, with the name of a file in the backup folder, or a full path in quotes. Only restore files you trust: backups are encrypted but not signed, so anyone who can write to the folder could put in a forged one, which would run with full rights on the database.
3. Type or paste the passphrase.
4. It backs up the current data, to a file ending in `_before-restore.dump.asc`, and prints its name.
5. It ends with `Restored ...` and the command that takes you back to the data from before. Then start the Site with `.\dev.cmd`.

The current data is replaced only in the last moment, once the backup has been restored completely beside it. If anything fails before that, such as a wrong passphrase or a damaged file, nothing changes. It also stops if the current data may have changed meanwhile. PostgreSQL's own upkeep can cause that too: make sure the Site is stopped, then try again.

#### On a new machine

You need this repo, the backup folder and the passphrase. Do not run setup first.

1. Follow [Setup](#setup). In `.env`, choose any database name, user and password: they need not match the old ones.
2. Copy the backup folder to the new machine, with `private-key.asc`, and set `BACKUP_DIR` to it.
3. Run `.\restore.cmd` with the name of the newest backup. It also puts back the public key.
4. Start the Site with `.\dev.cmd`.

To put back a missing public key without restoring, run `.\setup-backups.cmd`: it finds the private key and asks for its passphrase. It never replaces a key.

#### Recover one Review

To get back a single deleted or broken Review, without losing what changed since:

1. Restore a backup from when the Review was still right. **Note the name of the `_before-restore` file that it prints**: that is your current data.
2. Start the Site, open the Review and export it to Excel.
3. Stop the Site and restore the `_before-restore` file from step 1. Do not just take the newest backup: starting the Site and exporting in step 2 made newer ones, of the old data.
4. Start the Site, press New Review and import the Excel file there.

#### Try it without real data

`.\setup-backups.cmd test` and `.\restore.cmd test <file>` do the same on the test database, with keys and backups in `calebs-website-test` in the system's temporary folder. With `dev.cmd test` and in the E2E tests, `POST /backups` does too: it creates a throwaway key if there is none, with the passphrase `only fake data`. They never use `BACKUP_DIR`.

On other systems, run `node scripts/backups/setup-backups.mjs`, `backup.mjs` and `restore.mjs`, with the same arguments.

### Keeping AI agents out of the personal database

Claude Code is told in `CLAUDE.md` to use only the test database. Two safeguards back that up: `dev.cmd`, `setup-backups.cmd` and `restore.cmd` without `test` stop when `CLAUDECODE` is set, and a hook (`.claude/hooks/personal-data-guard.mjs`, needs Node) blocks commands and tool calls aimed at the personal database, its ports (5432, 8080, 4200) or the folder in `BACKUP_DIR`. They prevent accidents. They are not a lock: a script that connects by itself gets past them.

### By hand

This is what `dev.cmd` does, on the personal database:

```sh
docker compose up -d --wait postgres  # the backend reads .env itself
node scripts/backups/backup.mjs       # before any change to the tables

cd backend
mvn -B install -DskipTests            # needed so app can resolve sibling modules
export APP_LOCAL_MODE=true APP_BACKUP_COMMAND=node,../../scripts/backups/backup.mjs
mvn -pl app spring-boot:run             # http://localhost:8080/actuator/health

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
| `APP_BACKUP_COMMAND` | What `POST /backups` runs in local mode, split by commas. `dev.cmd` sets it. Without it, that endpoint answers 500 |
| `APP_LOCAL_UI_ORIGIN` | The one origin allowed in local mode. Default `http://localhost:4200` |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Personal database name and login (required without the last row) |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Default `localhost` and `5432` |
| `BACKUP_DIR` | Folder for encrypted backups of the personal database. See [Backups](#backups) |
| `SPRING_DATASOURCE_URL`, `_USERNAME`, `_PASSWORD` | Override the above, e.g. for a hosted database that needs URL options |

## Add a built-in Workout

In local mode, you create your own Workouts in Workout Timer. A built-in Workout is one without a user: everyone sees it, and nobody can change it on the Site. To add one, run SQL like this, which leaves `user_id` empty, for example in `docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'`. Positions set the order of the Exercises, and durations are in seconds. A Workout needs at least one Exercise, so add both in one statement:

```sql
WITH new_workout AS (
    INSERT INTO workout (name) VALUES ('Legs') RETURNING id  -- no user_id: built-in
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

What must not be on the public Site is checked on a real production build: that nothing for saving private data shows or is sent. It needs no backend or Docker, and never reaches the public one. When an applet starts saving, add it to `e2e/tests/production/saving-off.spec.ts`:

```sh
npx playwright test --config playwright.production.config.ts
```

The `browser-reviewer` agent (`.claude/agents/`) tries a change in a headless browser through Playwright MCP and reports console errors, network errors and broken behavior without editing. With `dev.cmd test` running, ask Claude Code to use it, or from the repo root:

```sh
claude --agent browser-reviewer -p "Review the current change" --allowedTools "mcp__playwright__*" "Bash(git *)" "Bash(curl *)"
```

Install its browser first, and again after updating the version in the agent file: `npx @playwright/mcp@0.0.88 install-browser chrome-for-testing`.

### Local checks

`node scripts/local-checks.mjs` runs the hook tests, backup and restore tests, lockfile checks, formatting check, E2E type check, UI build, tests, mutation tests, E2E tests (also on the production build), Docker image build and Sonar, and ends in PASS or FAIL. It needs what each of those needs, above and below. A check that hangs is stopped and fails. In Claude Code, `/local-checks` runs the script and the browser review, as the change needs. A hook (`.claude/settings.json`, needs Node) stops the first `gh pr create` for each commit as a reminder; running it again goes through.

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
