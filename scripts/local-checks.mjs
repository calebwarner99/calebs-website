// Runs every local check that needs no judgment and ends in PASS or FAIL.
// Run from anywhere: node scripts/local-checks.mjs
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const logs = '.local-checks';
const windows = process.platform === 'win32';

if (existsSync(new URL('.env', root))) process.loadEnvFile(new URL('.env', root));

// `npx --no` fails on a missing package instead of downloading it.
// `minutes` only catches a hang, so it is far above a normal run: 5 unless set.
const checks = [
  { name: 'hooks', directory: '.', command: 'node --test ".claude/hooks/*.test.mjs"' },
  { name: 'backups', directory: '.', command: 'node --test "scripts/backups/*.test.mjs"' },
  // Fails when package-lock.json is out of step with package.json. Installs nothing.
  { name: 'lockfile-ui', directory: 'ui', command: 'npm ci --dry-run --ignore-scripts' },
  { name: 'lockfile-e2e', directory: 'e2e', command: 'npm ci --dry-run --ignore-scripts' },
  // Also covers scripts/ and e2e/, which have no Prettier of their own.
  {
    name: 'format',
    directory: 'ui',
    command:
      'npx --no -- prettier --config .prettierrc --check . ../scripts "../e2e/*.{ts,json}" ../e2e/tests',
  },
  // Playwright strips types without checking them.
  { name: 'e2e-types', directory: 'e2e', command: 'npx --no -- tsc' },
  { name: 'ui-build', directory: 'ui', command: 'npx --no -- ng build' },
  // CI: a test left on `.only` fails instead of silently skipping the rest.
  {
    name: 'ui-tests',
    directory: 'ui',
    command: 'npx --no -- ng test --watch=false',
    env: { CI: '1' },
  },
  { name: 'backend-tests', directory: 'backend', command: 'mvn -B verify' },
  {
    name: 'mutation-tests',
    directory: 'backend',
    // 100: any mutant that survives fails the check.
    command:
      'mvn -B -pl core test-compile org.pitest:pitest-maven:mutationCoverage -DmutationThreshold=100',
  },
  {
    name: 'e2e',
    directory: 'e2e',
    command: 'npx --no -- playwright test --forbid-only',
    // Above Playwright's own 5 minute wait for the backend, which says more when it gives up.
    minutes: 10,
  },
  {
    name: 'e2e-production',
    directory: 'e2e',
    command: 'npx --no -- playwright test --config playwright.production.config.ts --forbid-only',
  },
  {
    name: 'image',
    directory: '.',
    command: 'docker build -f backend/app/Dockerfile backend/',
    minutes: 10,
  },
  {
    name: 'sonar',
    directory: '.',
    command: 'node scripts/sonar.mjs',
    minutes: 10,
    // Killing the process tree does not reach a container.
    afterTimeout: 'docker rm -f calebs-website-sonar-scanner',
    skip: !process.env.SONAR_TOKEN && 'no SONAR_TOKEN in .env',
  },
];

// The shell's children outlive it unless the whole tree is killed.
function killTree(pid) {
  try {
    if (windows) execFileSync('taskkill', ['/pid', String(pid), '/t', '/f'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
}

let running;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (running) killTree(running);
    process.exit(1);
  });
}

// Resolves to whether the command succeeded within its time limit.
function run({ directory, command, env, minutes = 5, afterTimeout }, file) {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd: new URL(`${directory}/`, root),
      env: { ...process.env, NO_COLOR: '1', ...env },
      shell: true,
      // Its own process group, so that killTree reaches the children.
      detached: !windows,
      stdio: ['ignore', file, file],
    });
    running = child.pid;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
      if (afterTimeout) spawnSync(afterTimeout, { shell: true, stdio: 'ignore' });
    }, minutes * 60_000);
    const done = (passed) => {
      clearTimeout(timer);
      running = undefined;
      if (timedOut) writeSync(file, `\nStopped: still running after ${minutes} minutes.\n`);
      resolve(passed && !timedOut);
    };
    child.on('error', () => done(false));
    child.on('exit', (status) => done(status === 0));
  });
}

mkdirSync(new URL(logs, root), { recursive: true });

const failed = [];
const skipped = [];
for (const check of checks) {
  const { name, skip } = check;
  if (skip) {
    skipped.push(name);
    console.log(`SKIPPED  ${name}: ${skip}`);
    continue;
  }
  const log = `${logs}/${name}.log`;
  const file = openSync(new URL(log, root), 'w');
  const started = Date.now();
  const passed = await run(check, file);
  closeSync(file);
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`${passed ? 'PASS   ' : 'FAIL   '}  ${name} (${seconds}s)`);
  if (!passed) {
    failed.push(name);
    // npm ends a lockfile error with its help text, which would push the cause out of the tail.
    const [output] = readFileSync(new URL(log, root), 'utf8').split(
      'npm error Clean install a project',
    );
    const lines = output.trimEnd().split('\n');
    // Maven ends with boilerplate: its [ERROR] lines name the failing test.
    const errors = lines.filter((line) => line.startsWith('[ERROR]'));
    const tail = errors.length ? errors.slice(0, 25) : lines.slice(-25);
    console.log(`${tail.map((line) => `    ${line}`).join('\n')}\n    Full log: ${log}`);
  }
}

const note = skipped.length ? ` (skipped: ${skipped.join(', ')})` : '';
console.log(`\n${failed.length ? `FAIL: ${failed.join(', ')}` : 'PASS'}${note}`);
process.exitCode = failed.length ? 1 : 0;
