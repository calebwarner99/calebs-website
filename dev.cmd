@echo off
rem Starts the local database, backend and UI. Starts Docker Desktop if needed.
setlocal
cd /d "%~dp0"

if not exist .env (
  echo Missing .env. Copy .env.example to .env and fill it in.
  exit /b 1
)

docker info >nul 2>&1 || (
  echo Starting Docker Desktop...
  docker desktop start --timeout 120 || exit /b 1
)
docker compose up -d --wait || exit /b 1

cd backend
call mvn -B -q install -DskipTests || exit /b 1
start "backend" cmd /k mvn -pl app spring-boot:run

cd ..\ui
if not exist node_modules (
  call npm ci || exit /b 1
)
call npm start -- --open
