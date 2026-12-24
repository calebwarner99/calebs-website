// Runs every local check that needs no judgment and ends in PASS or FAIL.
// Run from anywhere: node scripts/local-checks.mjs
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const logs = '.local-checks';

if (existsSync(new URL('.env', root))) process.loadEnvFile(new URL('.env', root));

// [name, directory, command, why it is skipped]
const checks = [
  ['format', 'ui', 'npx prettier --check .'],
  ['ui-build', 'ui', 'npx ng build'],
  ['ui-tests', 'ui', 'npx ng test --watch=false'],
  ['backend-tests', 'backend', 'mvn -B verify'],
  [
    'mutation-tests',
    'backend',
    // 100: any mutant that survives fails the check.
    'mvn -B -pl core test-compile org.pitest:pitest-maven:mutationCoverage -DmutationThreshold=100',
  ],
  ['e2e', 'e2e', 'npx playwright test'],
  ['sonar', '.', 'node scripts/sonar.mjs', !process.env.SONAR_TOKEN && 'no SONAR_TOKEN in .env'],
];

mkdirSync(new URL(logs, root), { recursive: true });

const failed = [];
const skipped = [];
for (const [name, directory, command, skip] of checks) {
  if (skip) {
    skipped.push(name);
    console.log(`SKIPPED  ${name}: ${skip}`);
    continue;
  }
  const log = `${logs}/${name}.log`;
  const file = openSync(new URL(log, root), 'w');
  const started = Date.now();
  const { status } = spawnSync(command, {
    cwd: new URL(`${directory}/`, root),
    env: { ...process.env, NO_COLOR: '1' },
    shell: true,
    stdio: ['ignore', file, file],
  });
  closeSync(file);
  const seconds = Math.round((Date.now() - started) / 1000);
  console.log(`${status === 0 ? 'PASS   ' : 'FAIL   '}  ${name} (${seconds}s)`);
  if (status !== 0) {
    failed.push(name);
    const tail = readFileSync(new URL(log, root), 'utf8').trimEnd().split('\n').slice(-25);
    console.log(`${tail.map((line) => `    ${line}`).join('\n')}\n    Full log: ${log}`);
  }
}

const note = skipped.length ? ` (skipped: ${skipped.join(', ')})` : '';
console.log(`\n${failed.length ? `FAIL: ${failed.join(', ')}` : 'PASS'}${note}`);
process.exitCode = failed.length ? 1 : 0;
