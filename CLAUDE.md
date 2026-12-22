# calebs-website

Angular UI (`ui/`) + Spring Boot backend (`backend/`, Maven). See `README.md`.

Use the terms in the glossary:

@GLOSSARY.md

## Commands

- Backend test/build: `mvn -B verify` (in `backend/`)
- Backend run: `mvn -B install -DskipTests` then `mvn -pl app spring-boot:run` (in `backend/`)
- UI: `npm start`, `npx ng build`, `npx ng test --watch=false` (in `ui/`)
- Image: `docker build -f backend/app/Dockerfile backend/`
- Local DB: `docker compose up -d`

## Module rules

- `app` -> `infra`, `core`, `api`. Composition root, controllers, wiring.
- `infra` -> `core`, `api`. DB repos, external clients.
- `core`: domain logic. No Spring, JPA or `infra`.
- `api`: DTOs and OpenAPI spec only. No logic, no Spring.
- `ui` talks to `app` over HTTP only.
- Applets are packages (`xyz.calebwarner.{punsite,workout,vehicle,finance}`), not modules. UI: one lazy route per applet under `ui/src/app/`.
- No `/api` prefix or context path: `GET /punsite/puns/{id}`.
- Maven lives only under `backend/`. Versions are managed in `backend/pom.xml`.

## Env vars

- `PORT`: backend listen port
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`: local compose, from `.env`

## Git

Owner commits. Agent never commits.
