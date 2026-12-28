@echo off
rem Runs the Site in local mode. Starts Docker Desktop if needed.
rem   dev.cmd        on the personal database, at http://localhost:4200. Backs it up first.
rem   dev.cmd test   on an empty test database, at http://localhost:4201. Both can run at once.
setlocal
cd /d "%~dp0"

set APP_LOCAL_MODE=true
if /i "%~1"=="test" goto test
if not "%~1%~2"=="" (
  echo Unknown option "%~1%~2". Use dev.cmd or dev.cmd test.
  exit /b 1
)

if defined CLAUDECODE (
  echo dev.cmd uses the personal database, which AI agents must not touch. Use: dev.cmd test
  exit /b 1
)
if not exist .env (
  echo Missing .env. Copy .env.example to .env and fill it in.
  exit /b 1
)
set COMPOSE=docker compose up -d --wait postgres
set BACK_UP_FIRST=true
rem What the backend runs for POST /backups, from backend\app.
set APP_BACKUP_COMMAND=node,../../scripts/backups/backup.mjs
set TITLE=backend
set UI=--open
goto run

:test
rem Real environment variables win over .env. Keep these the same as in e2e/playwright.config.ts.
set PORT=8081
set APP_LOCAL_UI_ORIGIN=http://localhost:4201
set SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:5433/test
set SPRING_DATASOURCE_USERNAME=test
set SPRING_DATASOURCE_PASSWORD=test
set APP_BACKUP_COMMAND=node,../../scripts/backups/backup.mjs,test
set BACK_UP_FIRST=
rem -p, because COMPOSE_PROJECT_NAME would win over the name in the file and could replace the personal container.
set COMPOSE=docker compose -p calebs-website-test -f docker-compose.test.yml up -d --wait --force-recreate
set TITLE=test backend
set UI=--configuration e2e --port 4201
if not defined CLAUDECODE set UI=%UI% --open

:run
docker info >nul 2>&1 || (
  echo Starting Docker Desktop...
  docker desktop start --timeout 120 || exit /b 1
)
%COMPOSE% || exit /b 1

rem Before the backend starts, because it can change the tables.
if defined BACK_UP_FIRST (
  node scripts\backups\backup.mjs || (
    echo The Site does not start without a backup.
    exit /b 1
  )
)

cd backend
call mvn -B -q install -DskipTests || exit /b 1
start "%TITLE%" cmd /k mvn -pl app spring-boot:run
rem For the backend only: ng serve would use it instead of its own port.
set PORT=

cd ..\ui
if not exist node_modules (
  call npm ci || exit /b 1
)
call npm start -- %UI%
