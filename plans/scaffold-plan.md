# Scaffold Plan: calebs-website

Status: implemented. See notes at end.

## Goal

Personal website hosting several small apps behind one top navbar:

- punsite
- workout timer
- vehicle report
- finance app

Stack: Angular UI on Cloudflare Pages, Spring Boot backend in Docker on Render, Maven multi-module build, Neon PostgreSQL (prod), Docker PostgreSQL (local dev).

## Decided

| Item | Value |
|---|---|
| groupId | `xyz.calebwarner` |
| Base Java package | `xyz.calebwarner` |
| Feature packages | `xyz.calebwarner.{punsite,workout,vehicle,finance}` |
| Java | 25 (installed: 25.0.5.1) |
| Maven | 3.10.3 (installed) |
| Node / npm | 26.15.1 / 12.2.3 (installed) |
| Angular CLI | 22.3.2 (installed) |
| Spring Boot | latest stable GA at implementation; confirm it supports Java 25 |
| Database (prod) | Neon PostgreSQL |
| Database (local) | PostgreSQL in Docker (`docker-compose.yml`) |
| Frontend hosting | Cloudflare Pages (static `ui/` build) |
| Backend hosting | Render, Docker image built from `backend/app` |
| DNS | Cloudflare (domain registered there) |
| Docs | Implementer updates `README.md` and `CLAUDE.md` |
| Domain | `calebwarner.xyz` (to be purchased) |
| Aggregator | `backend/pom.xml`. Root `pom.xml` removed at scaffold (redundant). |
| Angular SSR | off. UI is a static SPA build. No Node server at runtime. |
| Git | Owner commits. Agent never commits. |

## Target layout

```
calebs-website/
  README.md
  GLOSSARY.md
  CLAUDE.md
  plans/
    scaffold-plan.md
  ui/                      Angular app (ng new). Not a Maven module.
  backend/                 aggregator pom (packaging=pom)
    pom.xml
    api/                   contracts: DTOs, OpenAPI spec. No logic, no Spring.
    core/                  domain logic per feature. No Spring, no DB.
    infra/                 DB repos, external clients, adapters. Depends on core.
    app/                   Spring Boot entry point, controllers, wiring. Depends on all.
```

Root `pom.xml` is not kept. Root holds non-Maven folders (`ui/`, docs) and `docker-compose.yml` (local Postgres). Maven lives only under `backend/`.

Module naming: plain role names. No `calebs-` prefix inside modules. Avoid `details` (vague); use `infra`.

## URLs and API

- UI: `https://calebwarner.xyz/` with Angular routes `/punsite`, `/workout`, `/vehicle`, `/finance`.
- API: `https://api.calebwarner.xyz/punsite/puns/{pun-id}`. `app` maps `GET /punsite/puns/{id}`. No `/api` prefix. No Spring context path.

Impact:

- **CORS.** UI origin (`calebwarner.xyz`) differs from API origin (`api.calebwarner.xyz`). `app` must allow `https://calebwarner.xyz` and `http://localhost:4200` (dev).
- **API base URL per env.** UI uses Angular environment files. Dev: `http://localhost:8080`. Prod: `https://api.calebwarner.xyz`. Generated TS client takes this base.
- **Same `/punsite` path on UI and API.** Not a conflict: different hosts.
- **Alternative (not chosen):** one origin, reverse proxy `calebwarner.xyz/api/...` to backend. Removes CORS but changes URL shape. Plan assumes subdomain.
- **DNS.** Needs `api` subdomain record pointing at backend host. Out of scope now.

## Dependency rules

```
app   -> infra, core, api
infra -> core, api
core  -> (none inside repo)
api   -> (none inside repo)
ui    -> talks to app over HTTP only. Uses generated TS client from api OpenAPI spec.
```

- `core` must not import Spring, JPA, or any infra class.
- `api` holds DTOs and OpenAPI spec only.
- `app` is the composition root. Holds `@SpringBootApplication`.
- Enforce direction by convention for now. Optional later: ArchUnit test in `app`.

## Feature organization

Feature packages, not feature modules:

```
backend/core/src/main/java/xyz/calebwarner/punsite/
backend/core/src/main/java/xyz/calebwarner/workout/
backend/core/src/main/java/xyz/calebwarner/vehicle/
backend/core/src/main/java/xyz/calebwarner/finance/
```

Same for `infra`, `api`, `app`. Split a feature into its own module only when it grows large or needs its own dependencies.

UI: one Angular app (`ui/`), one lazy-loaded route per feature. Feature folders under `ui/src/app/`, not separate Angular projects.

## Scaffolding method

Use standard tools. Do not hand-write boilerplate from memory.

| Piece | Tool | Notes |
|---|---|---|
| `ui/` | `ng new ui --routing --style=scss --ssr=false` | Run `ng new --help` first to confirm flags on Angular 22. Then `ng generate` per feature. |
| `backend/pom.xml` | Hand-written | Only hand-written pom. `packaging=pom`, `groupId=xyz.calebwarner`, modules list, `java.version=25`, Spring Boot version in `<dependencyManagement>`. |
| `api`, `core`, `infra` | `mvn archetype:generate` with `maven-archetype-quickstart`, run in `backend/` | `-DgroupId=xyz.calebwarner -DartifactId=<name> -Dpackage=xyz.calebwarner`. Delete generated `App.java` and `AppTest.java`. Set packaging jar. Add to aggregator. |
| `app` | Spring Initializr (`https://start.spring.io`), `curl` download of `starter.zip` | Unzip into `backend/app/`. Params: `type=maven-project`, `language=java`, `groupId=xyz.calebwarner`, `artifactId=app`, `packageName=xyz.calebwarner`, `javaVersion=25`, `bootVersion`, `dependencies`. |
| `backend/app/Dockerfile` | Hand-written | Multi-stage: Maven build on JDK 25, run on JRE 25 image. Build context is `backend/` (app depends on sibling modules): `docker build -f backend/app/Dockerfile backend/`. Binds `${PORT}`. |
| `docker-compose.yml` (root) | Hand-written | Postgres service for local dev only. Named volume. Credentials from local `.env`, not committed. |
| `ui/public/_redirects` | Hand-written | `/* /index.html 200` so deep links like `/punsite` load on Cloudflare Pages. |

Why not IntelliJ wizard: IntelliJ MCP has no "create module" tool. Wizard uses same Initializr service, so CLI gives equal result.

Why not hand-written `app`: Initializr sets correct plugin, parent, and starter versions.

## Dependencies per module

| Module | Starter / deps |
|---|---|
| app | `spring-boot-starter-web`, `spring-boot-starter-validation`, `spring-boot-starter-actuator` (optional) |
| infra | `spring-boot-starter-data-jpa`, `org.postgresql:postgresql` (runtime). Depends on `core`, `api`. Added when a feature needs DB (see open decisions). |
| core | none (plain Java) |
| api | none; OpenAPI tooling added later |

Spring Boot auto-config only runs in `app`.

## Build and verify

1. Versions: done (see Decided). Re-check only if env changes.
2. In `backend/`: `mvn -B verify`. Expect all modules green.
3. In `ui/`: `ng build`. Expect clean build.
4. `app` run: `mvn -pl app spring-boot:run`. Hit actuator or a stub endpoint. If infra DB wired, Postgres must be running first.
5. IntelliJ (`.idea/` exists at repo root): `build_project` and `get_project_modules` via MCP. Root `pom.xml` removal may need IntelliJ Maven reimport.

## Open decisions (remaining)

None blocking.

Resolved: DB deferred until first feature needs it. Local Postgres via Docker compose. Prod DB is Neon. Owner builds and pushes the Docker image to Render.

## Out of scope for this plan

- Creating Cloudflare, Render, Neon accounts; DNS records; secrets (owner does)
- Running the Render deploy and Pages connection (owner does; scaffold provides Dockerfile and config)
- CI pipeline
- Auth
- Actual feature logic for punsite, workout timer, vehicle report, finance app
- Styling and design system

## Acceptance criteria

- `plans/` dir exists (this file).
- Root `pom.xml` removed. Maven only under `backend/`.
- `ui/` created by `ng new`, builds with `ng build`. SSR off.
- `backend/` aggregator with four child modules (`api`, `core`, `infra`, `app`).
- `mvn -B verify` in `backend/` passes.
- `app` starts with `spring-boot:run`.
- Dependency rules above hold (check poms).
- `app` CORS allows `https://calebwarner.xyz` and `http://localhost:4200`.
- `app` binds `server.port=${PORT:8080}`.
- `backend/app/Dockerfile` builds image. Container starts with `PORT` and DB env vars set (once DB wired).
- `docker compose up` starts local Postgres.
- `ui/public/_redirects` present. `ng build` output is static files.
- `README.md` updated: setup, run, build, deploy outline.
- `CLAUDE.md` updated: build/run commands, module rules, env var names (no values).
- No secrets committed. `.env` in `.gitignore`.
- Packages under `xyz.calebwarner`.
- No commits by agent. Owner commits.

## Risks

- Quickstart archetype output includes Java 8 / JUnit 4 defaults on some versions. Verify `maven.compiler.release` and JUnit version after generation; fix to Java 25.
- Initializr zip includes its own parent pom. Decided: drop it. `app` parent is `backend` aggregator. `backend/pom.xml` imports `spring-boot-dependencies` BOM in `<dependencyManagement>`. Record any deviation in this file.
- Spring Boot GA may lag Java 25 support. Confirm before picking version.
- Angular 22 flags may differ from plan. Check `ng new --help`.
- Neon requires SSL (`sslmode=require`). Free tier may scale to zero; first query slow.
- Cloudflare Pages deep links 404 without `_redirects`.
- Angular 22 build output path may differ from `dist/ui/browser`. Check after `ng build`.

## Implementation notes (2026-12-22)

Status: implemented. Deviations and additions:

- Spring Boot 4.2.1. `spring-boot-starter-web` is `spring-boot-starter-webmvc` in Boot 4.
- No Boot parent pom, so `backend/pom.xml` sets `maven.compiler.parameters` and the `repackage` goal itself.
- `infra` depends on `core` and `api`, without JPA or the Postgres driver (DB deferred).
- OpenAPI spec and generated TS client not added (tooling comes later).
- Dropped from generated output: Maven wrapper, `HELP.md`, `.mvn/` folders, `app`'s own `.gitignore`.
- `spring-boot:run` needs a prior `mvn install` for sibling modules.
- Added: `.env.example`, `backend/.dockerignore`, CORS tests.
- Postgres 18 image; volume mounts at `/var/lib/postgresql`.
