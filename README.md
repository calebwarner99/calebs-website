# calebs-website

Personal site hosting several applets behind one navbar: Finance Review, Vehicle Report, Punsite, Workout Timer. See `GLOSSARY.md` for terms.

## Tech stack

| Part | Tech | Hosting |
|---|---|---|
| `ui/` | Angular 22, static SPA | Cloudflare Pages |
| `backend/` | Java 25, Spring Boot 4.2, Maven multi-module | Render (Docker) |
| Database | PostgreSQL | Neon (prod), Docker (local) |

| Area | Tech |
|---|---|
| UI language | TypeScript 6, RxJS 7 |
| UI look and feel | Bulma (not installed yet), SCSS |
| UI test and format | Vitest, jsdom, Prettier |
| UI packages | npm 12, Node 26 |
| Backend starters | Spring Web MVC, Validation, Actuator |
| Backend tests | Spring Boot test starters |
| Containers | Docker, Eclipse Temurin 25 images, PostgreSQL 18 (local) |
| DNS | Cloudflare |
| Saved data | PostgreSQL, not browser `localStorage` |
| Login | Spring Security (not added yet) |

### Bulma

Load only the parts in use; do not import `bulma.min.css`. Run `npm install bulma` in `ui/`, then in `ui/src/styles.scss`:

```scss
// set colors and fonts here
@use "bulma/sass/utilities" with (
  $primary: #00695c // example color
);

// one line per part in use
@forward "bulma/sass/base";
@forward "bulma/sass/elements/button";
@forward "bulma/sass/elements/title";
@forward "bulma/sass/components/navbar";
@forward "bulma/sass/grid/columns";
@forward "bulma/sass/form";

// required: gives CSS variables their values
@forward "bulma/sass/themes";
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

```sh
docker compose up -d                  # local Postgres (app does not use it yet)

cd backend
mvn -B install -DskipTests            # needed so app can resolve sibling modules
mvn -pl app spring-boot:run           # http://localhost:8080/actuator/health

# second terminal, from repo root
cd ui
npm start                             # http://localhost:4200
```

Rerun `mvn -B install -DskipTests` after changing `api`, `core` or `infra`.

## Build and test

```sh
(cd backend && mvn -B verify)
(cd ui && npx ng build && npx ng test --watch=false)
```

## Deploy outline

**Backend (Render).** Build from the repo root, push to a registry, deploy that image on Render.

```sh
docker build --platform linux/amd64 -f backend/app/Dockerfile -t <registry>/<image>:<tag> backend/
docker push <registry>/<image>:<tag>
```

The app listens on `PORT` (default 8080). Health check path: `/actuator/health`.

**UI (Cloudflare Pages).** Root directory `ui`, build command `npx ng build`, output directory `dist/ui/browser`.
`ui/public/_redirects` handles deep links.

**DNS (Cloudflare).** `calebwarner.xyz` to Pages, `api.calebwarner.xyz` to Render.
