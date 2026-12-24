// Analyzes the backend and UI on the local SonarQube and lists the open issues, failing if any.
// Run from anywhere: node scripts/sonar.mjs
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const host = 'http://localhost:9000';
const projects = ['calebs-website-backend', 'calebs-website-ui'];

if (existsSync(new URL('.env', root))) process.loadEnvFile(new URL('.env', root));
const token = process.env.SONAR_TOKEN;
if (!token) fail('Set SONAR_TOKEN in .env: see the Sonar section of README.md.');

const run = (command, directory = '.') =>
  execSync(command, { cwd: new URL(`${directory}/`, root), stdio: 'inherit' });

async function get(path) {
  const authorization = `Basic ${Buffer.from(`${token}:`).toString('base64')}`;
  const response = await fetch(host + path, { headers: { authorization } });
  if (!response.ok) fail(`${path} answered ${response.status}. Is SONAR_TOKEN a valid user token?`);
  return response.json();
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

run('docker compose --profile sonar up -d --wait sonarqube');

// app writes the one coverage report for all modules.
const jacoco = fileURLToPath(new URL('backend/app/target/site/jacoco-aggregate/jacoco.xml', root));
run(
  'mvn -B verify org.sonarsource.scanner.maven:sonar-maven-plugin:sonar ' +
    `-Dsonar.host.url=${host} "-Dsonar.coverage.jacoco.xmlReportPaths=${jacoco}"`,
  'backend',
);
run('npx ng test --watch=false --coverage', 'ui');
// Named so that local-checks.mjs can remove it if it hangs.
run('docker compose --profile sonar run --rm --name calebs-website-sonar-scanner sonar-scanner');

// The server works through the uploads after the scanners return.
for (const project of projects) {
  while (true) {
    const { queue, current } = await get(`/api/ce/component?component=${project}`);
    if (queue.length === 0 && current && !['PENDING', 'IN_PROGRESS'].includes(current.status)) {
      if (current.status !== 'SUCCESS') fail(`Analysis of ${project} ended ${current.status}.`);
      break;
    }
    await sleep(2000);
  }

  const { total, issues } = await get(
    `/api/issues/search?componentKeys=${project}&resolved=false&ps=500`,
  );
  console.log(`\n${project}: ${total} open issues. ${host}/dashboard?id=${project}`);
  if (total > 0) process.exitCode = 1;
  for (const { severity, component, line, message } of issues) {
    console.log(`  ${severity} ${component.split(':')[1]}:${line ?? '-'} ${message}`);
  }
}
