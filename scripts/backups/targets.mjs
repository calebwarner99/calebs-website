// The databases that the backup scripts work on: the personal one, or with `test` as the first argument the
// test database of docker-compose.test.yml, with throwaway keys and backups in the temporary folder.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { root } from './backups.mjs';

/** The passphrase of the key that backup.mjs creates for the test database, whose data is fake. */
export const TEST_PASSPHRASE = 'only fake data';

/**
 * Returns the target that the command line names, and the file after it if the script takes one. Anything
 * else is an error, so that a typing mistake in `test` never means the personal database.
 */
export function chooseTarget({ takesFile = false, args = process.argv.slice(2) } = {}) {
  const isTest = args[0]?.toLowerCase() === 'test';
  const others = isTest ? args.slice(1) : args;
  if (!takesFile && others.length) {
    throw new Error(`Unknown argument: ${others[0]}. Use none, or test for the test database.`);
  }
  if (takesFile && others.length !== 1) {
    throw new Error(
      'Name one backup, in quotes if it has spaces: restore.cmd <file>, or restore.cmd test <file> for ' +
        'the test database.',
    );
  }
  return { target: isTest ? testTarget() : personalTarget(readSettings()), file: others[0] };
}

function testTarget() {
  const files = join(tmpdir(), 'calebs-website-test');
  const folder = join(files, 'backups').replaceAll('\\', '/');
  mkdirSync(folder, { recursive: true });
  // -p, because COMPOSE_PROJECT_NAME would win over the name in the file.
  const compose = ['compose', '-p', 'calebs-website-test', '-f', 'docker-compose.test.yml'];
  return {
    isTest: true,
    exec: [...compose, 'exec', '-T', 'postgres'],
    start: [...compose, 'up', '-d', '--wait'],
    backendPort: 8081,
    folder,
    publicKey: join(files, 'public-key.asc'),
  };
}

function readSettings() {
  if (process.env.CLAUDECODE) {
    throw new Error(
      'This uses the personal database, which AI agents must not touch. Pass `test` first, for the test ' +
        'database.',
    );
  }
  const file = join(root, '.env');
  if (!existsSync(file)) throw new Error('Missing .env. Copy .env.example to .env and fill it in.');
  // Not loaded into the environment, where docker compose would prefer it to its own reading of .env.
  return { ...parseEnv(readFileSync(file, 'utf8')), ...process.env };
}

export function personalTarget(settings) {
  const elsewhere =
    settings.SPRING_DATASOURCE_URL ||
    !/^(localhost|127\.0\.0\.1)?$/.test(settings.POSTGRES_HOST ?? '') ||
    !/^(5432)?$/.test(settings.POSTGRES_PORT ?? '');
  if (elsewhere) {
    throw new Error(
      'SPRING_DATASOURCE_URL, POSTGRES_HOST or POSTGRES_PORT points the backend at another database than ' +
        'the one that is backed up. Unset it.',
    );
  }
  return {
    isTest: false,
    exec: ['compose', 'exec', '-T', 'postgres'],
    start: ['compose', 'up', '-d', '--wait', 'postgres'],
    backendPort: Number(settings.PORT || 8080),
    folder: settings.BACKUP_DIR,
    publicKey: join(root, '.backup-public-key.asc'),
  };
}

export function startDocker() {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' });
  } catch {
    console.log('Starting Docker Desktop...');
    try {
      execFileSync('docker', ['desktop', 'start', '--timeout', '120'], { stdio: 'inherit' });
    } catch {
      throw new Error('Docker is not running. Start it, then try again.');
    }
  }
}
