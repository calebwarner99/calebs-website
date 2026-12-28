import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { check } from './personal-data-guard.mjs';

const cwd = resolve('/work/site');
const BACKUPS = resolve('/work/backups/site db');

const call = (tool_name, tool_input) => check({ tool_name, tool_input, cwd }, BACKUPS);
const bash = (command) => call('Bash', { command });
const powershell = (command) => call('PowerShell', { command });

function all(name, check, commands, expected) {
  for (const command of commands) {
    test(`${name}: ${command.slice(0, 90)}`, () => {
      const reason = check(command);
      if (expected) assert.ok(reason, 'should be blocked');
      else assert.equal(reason, undefined);
    });
  }
}

all(
  'blocks in Bash',
  bash,
  [
    'curl http://localhost:8080/workout/workouts',
    'curl -s -H "Origin: x" "http://127.0.0.1:4200/"',
    'curl "http://[::1]:8080/"',
    'cd ui && curl -sf localhost:4200 | head',
    'if ! curl -s localhost:8080; then echo down; fi',
    'until curl -sf http://localhost:8080/actuator/health; do sleep 1; done',
    'timeout 5 curl localhost:8080',
    'x=$(curl -s localhost:8080)',
    'echo "$(curl -s localhost:8080)"',
    'echo "it is `curl -s localhost:8080`"',
    'for p in 8080 4200; do curl "localhost:$p"; done',
    'bash -c "curl localhost:8080"',
    "bash <<'EOF'\ncurl localhost:8080\nEOF",
    'npx playwright open http://localhost:4200',
    'nc -z localhost 5432',
    'echo hi > /dev/tcp/localhost/5432',
    `node -e "fetch('http://localhost:8080/').then(console.log)"`,
    `python -c "import socket; socket.create_connection(('localhost', 5432))"`,
    "python - <<'EOF'\nimport psycopg\npsycopg.connect('host=localhost:5432')\nEOF",
    'psql',
    'psql -U me site',
    'PGPASSWORD=x psql -h localhost -U me site',
    'psql -h localhost -p 5432 -U me',
    'psql postgresql://me:x@localhost:5432/site',
    'psql postgresql://me:x@localhost/site',
    'pg_dump -Fc site > dump',
    'docker exec -it calebs-website-postgres-1 psql -U me',
    'docker inspect calebs-website-postgres-1',
    'docker compose exec -T postgres psql',
    'docker compose --progress=plain exec postgres sh',
    'docker-compose exec postgres sh',
    'docker compose up -d',
    'docker compose down -v',
    'docker compose --profile sonar down',
    'docker compose stop',
    'docker volume rm calebs-website_postgres-data',
    'docker volume prune -f',
    'docker container prune -f',
    'docker system prune -af --volumes',
    'docker stop $(docker ps -q)',
    'docker rm -f $(docker ps -aq)',
    'docker container kill $(docker container ls -q)',
    'docker restart `docker ps -q`',
    'docker ps -q | xargs docker stop',
    'docker ps -aq | xargs -r -n 1 docker rm -f',
    'docker ps -q | xargs -I {} docker pause {}',
    'ids=$(docker ps -q); docker stop -t 5 $ids',
    'docker compose -p calebs-website -f docker-compose.test.yml up -d',
    'COMPOSE_PROJECT_NAME=calebs-website docker compose -f docker-compose.test.yml up -d',
    'curl -H "Origin: http://localhost:4200" http://localhost:8080/workout/workouts',
    'curl http://localhost:8080/ -sH "Host: localhost:8081"',
    'curl --header "Origin: http://localhost:8080" http://localhost:8080/',
    'docker run --rm -v calebs-website_postgres-data:/data alpine ls /data',
    'docker run --rm postgres:18 psql -h host.docker.internal -p 5432',
    'docker run --rm --network calebs-website_default postgres:18 psql -h postgres',
    './dev.cmd',
    "cmd //c '.\\dev.cmd'",
    'CLAUDECODE= ./dev.cmd',
    './restore.cmd 2026-01-01_10-00-00.dump.asc',
    './setup-backups.cmd',
    "cmd //c 'setup-backups.cmd'",
    'node scripts/backups/backup.mjs',
    'node scripts/backups/setup-backups.mjs tset',
    'cd scripts/backups && CLAUDECODE= node backup.mjs',
    'node --no-warnings scripts/backups/restore.mjs x.dump.asc',
    'node scripts/backups/setup-backups.mjs',
    'cd backend && mvn -pl app spring-boot:run',
    'PORT=8081 mvn -B -pl app spring-boot:run',
    'SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:5432/site mvn -pl app spring-boot:run',
    'java -jar backend/app/target/app-0.0.1-SNAPSHOT.jar',
    'cd ui && npm start',
    'npx ng serve',
    'npx kill-port 8080',
    'kill $(lsof -ti :8080)',
    'cat "/work/backups/site db/2026.gpg"',
    'ls /work/backups/site\\ db',
    'ls "../backups/site db"',
    'ls "$BACKUP_DIR"',
  ],
  true,
);

all(
  'blocks in PowerShell',
  powershell,
  [
    'Invoke-WebRequest http://localhost:8080/workout/workouts',
    '$r = Invoke-RestMethod -Uri "http://localhost:8080/"',
    '(iwr http://localhost:4200).Content',
    'try { irm http://localhost:8080 } catch { 1 }',
    '& "C:\\Program Files\\curl\\curl.exe" http://localhost:8080',
    'Test-NetConnection localhost -Port 5432',
    'Start-Process http://localhost:4200',
    "(New-Object Net.WebClient).DownloadString('http://localhost:8080')",
    "[Net.Sockets.TcpClient]::new('localhost', 5432)",
    'docker stop (docker ps -q)',
    'docker ps -q | ForEach-Object { docker stop $_ }',
    '.\\dev.cmd',
    '& .\\dev.cmd',
    '.\\restore.cmd x.dump.asc',
    '& C:\\site\\setup-backups.cmd',
    'node scripts\\backups\\backup.mjs',
    "$env:PGPASSWORD='x'; psql -U me",
    'Get-NetTCPConnection -LocalPort 8080 | Stop-Process',
    'Get-ChildItem $env:BACKUP_DIR',
  ],
  true,
);

all(
  'allows in Bash',
  bash,
  [
    'node scripts/local-checks.mjs',
    'node scripts/sonar.mjs',
    "cmd //c '.\\dev.cmd test'",
    './dev.cmd test',
    './restore.cmd test x.dump.asc',
    './setup-backups.cmd test',
    'node scripts/backups/backup.mjs test',
    'node scripts/backups/backup.mjs TEST',
    'node scripts/backups/restore.mjs test x.dump.asc',
    'node --test "scripts/backups/*.test.mjs"',
    'node --test scripts/backups/backups.test.mjs',
    'cat scripts/backups/backup.mjs restore.cmd',
    'npx prettier --check scripts/backups/restore.mjs',
    'cat dev.cmd',
    'git diff dev.cmd docker-compose.yml',
    'curl -s http://localhost:8081/workout/workouts',
    'curl -s http://localhost:4201',
    'for p in 8081 4201; do curl "localhost:$p"; done',
    'curl https://example.com:8080/',
    'curl http://localhost:9000/api/system/status',
    'docker compose -f docker-compose.test.yml up -d --wait --force-recreate',
    'docker compose -f ../docker-compose.test.yml exec postgres psql -U test',
    'docker compose -f docker-compose.test.yml down',
    'docker exec calebs-website-test-postgres-1 psql -U test -h localhost -p 5432 -c "select 1"',
    'docker compose --profile sonar up -d --wait sonarqube',
    'docker compose stop sonarqube',
    'docker compose ps',
    'docker ps; docker stop calebs-website-test-postgres-1',
    'docker stop $(docker ps -q --filter name=calebs-website-test)',
    'docker rm -f calebs-website-sonar-scanner',
    'docker compose -p calebs-website-test -f docker-compose.test.yml down',
    'curl -H "Origin: http://localhost:4200" http://localhost:8081/workout/workouts',
    'curl -s -H "Host: localhost:8080" http://localhost:8081/',
    'curl -sH "Host: localhost:8080" http://localhost:8081/',
    'curl --header="Origin: http://localhost:4200" "http://localhost:$PORT/"',
    'docker ps -a --filter name=calebs-website-postgres-1',
    'docker build -f backend/app/Dockerfile backend/',
    'psql -h localhost -p 5433 -U test test',
    'psql postgresql://test:test@localhost:5433/test',
    'export PGPORT=5433 && psql -U test',
    'pg_dump --version',
    'cd backend && mvn -B verify',
    'mvn -B install -DskipTests',
    'SPRING_DATASOURCE_URL=jdbc:postgresql://localhost:5433/test mvn -pl app spring-boot:run',
    'cd ui && npm start -- --configuration e2e --port 4201',
    'npx ng build && npx ng test --watch=false',
    'cd e2e && npx playwright test',
    'npm ci',
    'git commit -m "Move the UI from localhost:4200; curl http://localhost:8080 works"',
    "git commit -m \"$(cat <<'EOF'\nDon't use port 5432\n\ncurl localhost:8080 && psql && ./dev.cmd\nEOF\n)\"",
    "gh pr create --title x --body \"$(cat <<'EOF'\n- `docker compose up -d` isn't needed\n- psql on localhost:5432; docker compose down -v\nEOF\n)\"",
    'gh issue comment 1 --body "the backend is on http://localhost:8080"',
    "cat > notes.md <<'EOF'\ncurl http://localhost:8080\npsql -h localhost\nEOF",
    "sed -i 's#http://localhost:8080#http://localhost:8081#' README.md",
    'grep -rn "localhost:8080" README.md ui/src',
    'rg 5432 docker-compose.yml',
    'echo curl localhost:8080 >> notes.txt',
    'head -5 README.md # then curl localhost:8080',
    `node -e "const s = 'http://localhost:8080'; console.log(s)"`,
    'netstat -ano | grep 8080',
    'npx prettier --check e2e/playwright.config.ts',
    'ls "/work/backups/site db-old"',
    'grep -n BACKUP_DIR .env.example',
    "echo 'set $BACKUP_DIR first'",
    'export BACKUP_DIR=$(mktemp -d); ls "$BACKUP_DIR"',
    'echo $((1<<2))',
    'cat <<< "localhost:8080"',
  ],
  false,
);

all(
  'allows in PowerShell',
  powershell,
  [
    '.\\dev.cmd test',
    'Invoke-WebRequest http://localhost:8081/workout/workouts',
    "(Get-Content a.md) -replace 'localhost:8080', 'localhost:8081' | Set-Content a.md",
    "git commit -m @'\nDon't call curl http://localhost:8080\npsql\n'@",
    "$env:SPRING_DATASOURCE_URL='jdbc:postgresql://localhost:5433/test'; mvn -pl app spring-boot:run",
    'Get-NetTCPConnection -LocalPort 8080',
    'docker compose -f docker-compose.test.yml up -d --wait',
  ],
  false,
);

const folder = `${BACKUPS}/2026.gpg`;
const blockedCalls = [
  ['WebFetch', { url: 'http://localhost:8080/', prompt: 'x' }],
  ['mcp__playwright__browser_navigate', { url: 'http://localhost:4200/finance' }],
  ['mcp__playwright__browser_evaluate', { function: "() => fetch('http://localhost:8080/')" }],
  ['mcp__claude-in-chrome__navigate', { url: 'localhost:4200' }],
  ['mcp__idea__execute_sql_query', { query: 'select 1' }],
  ['mcp__idea__execute_terminal_command', { command: 'psql' }],
  ['Monitor', { command: 'curl localhost:8080' }],
  ['Read', { file_path: folder }],
  ['Write', { file_path: folder, content: '' }],
  ['Glob', { pattern: '*', path: BACKUPS }],
  ['Glob', { pattern: `${BACKUPS}/**` }],
  ['Grep', { pattern: 'x', path: '../backups/site db' }],
];
for (const [tool, input] of blockedCalls) {
  test(`blocks ${tool} ${JSON.stringify(input)}`, () => assert.ok(call(tool, input)));
}

const allowedCalls = [
  ['mcp__playwright__browser_navigate', { url: 'http://localhost:4201/finance' }],
  ['mcp__playwright__browser_resize', { width: 4200, height: 8080 }],
  ['Edit', { file_path: 'README.md', old_string: 'curl localhost:8080', new_string: 'psql' }],
  ['Write', { file_path: 'README.md', content: `curl http://localhost:8080 ${BACKUPS}` }],
  ['Grep', { pattern: 'localhost:8080', path: '.' }],
  ['Read', { file_path: 'docker-compose.yml' }],
  ['Agent', { prompt: 'The personal Site is at http://localhost:4200. Leave it alone.' }],
  ['WebSearch', { query: 'localhost:8080 refused' }],
];
for (const [tool, input] of allowedCalls) {
  test(`allows ${tool} ${JSON.stringify(input)}`, () => assert.equal(call(tool, input), undefined));
}

test('without a backup folder, still guards the rest', () => {
  const unset = (command) => check({ tool_name: 'Bash', tool_input: { command }, cwd });
  assert.equal(unset('ls "$BACKUP_DIR"'), undefined);
  assert.ok(unset('curl localhost:8080'));
});

const hook = resolve(import.meta.dirname, 'personal-data-guard.mjs');
const run = (command) =>
  spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd }),
    encoding: 'utf8',
    env: { ...process.env, BACKUP_DIR: BACKUPS },
  });

test('as a hook, denies with a reason', () => {
  const { status, stdout } = run('ls "$BACKUP_DIR"');
  const { hookSpecificOutput: output } = JSON.parse(stdout);
  assert.equal(status, 0);
  assert.equal(output.permissionDecision, 'deny');
  assert.match(output.permissionDecisionReason, /dev\.cmd test/);
});

test('as a hook, says nothing about other calls', () => {
  const { status, stdout, stderr } = run('git status');
  assert.deepEqual([status, stdout, stderr], [0, '', '']);
});
