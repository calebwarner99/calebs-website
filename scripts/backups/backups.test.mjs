// Backs up and restores databases with fake data, in containers of its own, with throwaway keys in a
// temporary folder. Needs Docker, and no .env: node --test scripts/backups/*.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { backUp, backupFolder, restore, root, setUpKeys } from './backups.mjs';
import { chooseTarget, personalTarget } from './targets.mjs';

const PASSPHRASE = 'throwaway: "$HOME" é ✓ \\';
const DATA = `
  CREATE TABLE review (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL UNIQUE,
    amount numeric(12, 2),
    file bytea,
    saved_at timestamptz DEFAULT now()
  );
  INSERT INTO review (name, amount, file) VALUES
    ('Fake "review" é ✓', 1234.50, '\\x00ff0d0a1a'), (E'two\\nlines', NULL, NULL);
  INSERT INTO review (name, amount) SELECT 'Fake ' || n, n / 100.0 FROM generate_series(1, 5000) n;
`;

const files = mkdtempSync(join(tmpdir(), 'backups-test-'));
const containers = [];
const docker = (args, input) =>
  execFileSync('docker', args, {
    input,
    encoding: 'utf8',
    maxBuffer: 2 ** 28,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

/** Starts an empty database in memory, in a container that nothing else uses. */
async function startDatabase(user, database) {
  const settings = [`POSTGRES_USER=${user}`, `POSTGRES_DB=${database}`, 'POSTGRES_PASSWORD=fake'];
  const id = docker([
    ...['run', '-d', '--rm', '--tmpfs', '/var/lib/postgresql'],
    ...settings.flatMap((setting) => ['-e', setting]),
    // Autovacuum writes statistics, which restore can take for a change of the data.
    ...['postgres:18', '-c', 'autovacuum=off'],
  ]).trim();
  containers.push(id);
  for (let tries = 0; ; tries++) {
    try {
      docker(['exec', id, 'pg_isready', '-h', '127.0.0.1']);
      return id;
    } catch (error) {
      if (tries === 60) throw error;
      await sleep(500);
    }
  }
}

const inDatabase = (id, script, input) => docker(['exec', '-i', id, 'sh', '-c', script], input);
/** Not in a database's container: see backUp. */
const inGpg = (script, input) =>
  docker(['run', '--rm', '-i', '--entrypoint', 'sh', 'postgres:18', '-c', script], input);
const query = (id, statements) =>
  inDatabase(id, 'psql -X -qtA -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"', statements);
/** Everything in the database as SQL, without who owns it. The key only keeps two dumps comparable. */
const contents = (id) =>
  inDatabase(id, 'pg_dump --no-owner --restrict-key=x -U "$POSTGRES_USER" "$POSTGRES_DB"');
/** assert.equal would print both dumps in full. */
const assertContents = (id, expected) => assert.ok(contents(id) === expected, 'the data differs');
const databases = (id) => query(id, 'SELECT datname FROM pg_database ORDER BY 1');

const unasked = () => assert.fail('asked for a passphrase');
const answer = (passphrase = PASSPHRASE) => ({ ask: () => passphrase, askNew: unasked });
const setUp = (target) => setUpKeys(target, { ask: unasked, askNew: () => PASSPHRASE });
const backupsIn = ({ folder }) => readdirSync(folder).filter((name) => name !== 'private-key.asc');

/** A target with a folder of its own. Nothing listens on port 1. */
function newTarget(id) {
  const folder = mkdtempSync(join(files, 'machine-')).replaceAll('\\', '/');
  const publicKey = `${folder}-public-key.asc`;
  return { exec: ['exec', '-i', id], backendPort: 1, folder, publicKey };
}

/** Runs a program in the container as a script, whatever it was asked to run: "$@". */
const through = (script) => ({ ...target, exec: ['exec', '-i', id, 'bash', '-c', script, 'bash'] });

async function until(isTrue) {
  for (let tries = 0; !isTrue(); tries++) {
    assert.ok(tries < 300, 'waited too long');
    await sleep(100);
  }
}

/** Runs a function of backups.mjs in a Node of its own, for as long as `isTrue` needs, then kills it. */
async function killOnce(isTrue, code, ...args) {
  const module = pathToFileURL(join(import.meta.dirname, 'backups.mjs'));
  const script = `import * as backups from '${module}'; const args = JSON.parse(process.argv[1]); ${code}`;
  const child = spawn(
    process.execPath,
    ['--input-type=module', '-e', script, JSON.stringify(args)],
    { stdio: 'ignore' },
  );
  const exited = new Promise((resolve) => child.on('exit', (_, signal) => resolve(signal)));
  try {
    await until(isTrue);
  } finally {
    child.kill('SIGKILL');
  }
  assert.equal(await exited, 'SIGKILL', 'it ended by itself');
}

let id;
let target;

before(async () => {
  id = await startDatabase('someone', 'site');
  target = newTarget(id);
  assert.equal(await setUp(target), 'created');
});

beforeEach(() => {
  query(id, `DROP TABLE IF EXISTS review; ${DATA}`);
});

after(() => {
  if (containers.length) docker(['rm', '-f', '-v', ...containers]);
  rmSync(files, { recursive: true, force: true });
});

test('restores exactly what was backed up, and keeps what it replaced', async () => {
  const original = contents(id);
  assert.match(original, /Fake "review" é ✓/);
  const backup = await backUp(target);

  query(id, `DELETE FROM review WHERE amount > 5; CREATE TABLE later (id int); DROP TABLE later;`);
  query(id, `INSERT INTO review (name) VALUES ('Fake later');`);
  const changed = contents(id);
  const names = databases(id);
  const previous = await restore(target, backup, answer());

  assertContents(id, original);
  assert.equal(databases(id), names);
  assert.match(previous, /_before-restore/);

  await restore(target, previous, answer());
  assertContents(id, changed);
});

test('restores on a new machine that has only the backup folder', async () => {
  const backup = await backUp(target);
  const original = contents(id);
  const publicKey = readFileSync(target.publicKey, 'utf8');
  const newId = await startDatabase('someone_else', 'other');
  const newMachine = {
    ...target,
    exec: ['exec', '-i', newId],
    publicKey: join(files, 'new-machine-public-key.asc'),
  };

  await restore(newMachine, backup, answer());

  assertContents(newId, original);
  assert.equal(readFileSync(newMachine.publicKey, 'utf8'), publicKey);
  assert.match(await backUp(newMachine), /\.dump\.asc$/);
});

test('backs up what changed while it waited for the passphrase', async () => {
  const backup = await backUp(target);
  const ask = () => {
    query(id, `INSERT INTO review (name) VALUES ('Fake late');`);
    return PASSPHRASE;
  };

  const previous = await restore(target, backup, { ask });

  assert.doesNotMatch(contents(id), /Fake late/);
  await restore(target, previous, answer());
  assert.match(contents(id), /Fake late/);
});

test('does not replace data that changed after it was backed up', async () => {
  const backup = await backUp(target);
  const names = databases(id);
  const say = (message) => {
    if (message === 'Restoring...') query(id, `INSERT INTO review (name) VALUES ('Fake late');`);
  };

  await assert.rejects(
    restore(target, backup, { ...answer(), say }),
    /may have changed during the restore/,
  );

  assert.match(contents(id), /Fake late/);
  assert.equal(databases(id), names);
});

test('knows whether the data was replaced when the last step reports an error', async () => {
  const backup = await backUp(target);
  const original = contents(id);
  // Runs the swap, but reports a failure. With "down", nothing works from then on.
  const failing = (down) =>
    through(`
      [ ! -e /tmp/down ] || exit 1
      input=$(mktemp)
      cat > "$input"
      "$@" < "$input" || exit
      if grep -q 'RENAME TO' "$input"; then ${down ? 'touch /tmp/down;' : ''} echo lost >&2; exit 1; fi`);

  query(id, 'DELETE FROM review;');
  await restore(failing(false), backup, answer());
  assertContents(id, original);

  query(id, 'DELETE FROM review;');
  const error = await restore(failing(true), backup, answer()).catch((reason) => reason);
  assert.equal(error.isUnclear, true);
  assert.match(error.message, /may be replaced or not/);
  assertContents(id, original);
});

test('a killed backup leaves only a file that is clearly incomplete', async () => {
  const before = backupsIn(target);
  const added = () => backupsIn(target).filter((name) => !before.includes(name));
  // A dump that goes on until told to stop.
  const slow = through(`
    mkdir -p /tmp/slow
    printf '%s\\n' '#!/bin/sh' 'until [ -e /tmp/stop ]; do head -c 50000 /dev/urandom; sleep 0.1; done' > /tmp/slow/pg_dump
    chmod +x /tmp/slow/pg_dump
    PATH=/tmp/slow:$PATH exec "$@"`);

  await killOnce(
    () => added().some((name) => statSync(join(target.folder, name)).size > 0),
    'await backups.backUp(args[0]);',
    slow,
  );

  inDatabase(id, 'touch /tmp/stop');
  // What ran in the container finishes by itself and cleans up.
  await until(() => !inDatabase(id, 'ps -eo comm | grep gpg || true'));

  assert.equal(added().length, 1);
  const [partial] = added();
  assert.match(partial, /\.dump\.asc\.partial$/);
  const current = contents(id);
  await assert.rejects(restore(target, join(target.folder, partial), answer()), /not be read/);
  assertContents(id, current);
});

test('a killed restore leaves the current data usable, and the next one works', async () => {
  // Checks each row slowly, but only in the database that the backup is loaded into.
  query(
    id,
    `CREATE FUNCTION check_slowly() RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN
       IF current_database() = 'backup_restore_incoming' THEN PERFORM pg_sleep(120); END IF;
       RETURN true;
     END $$;
     CREATE TABLE slow (id int CHECK (check_slowly()));
     INSERT INTO slow VALUES (1);`,
  );
  const slow = await backUp(target);
  query(id, 'DROP TABLE slow; DROP FUNCTION check_slowly;');
  const backup = await backUp(target);
  const original = contents(id);
  query(id, `INSERT INTO review (name) VALUES ('Fake late');`);
  const current = contents(id);

  await killOnce(
    () => query(id, "SELECT count(*) FROM pg_stat_activity WHERE wait_event = 'PgSleep'") > 0,
    'await backups.restore(args[0], args[1], { ask: () => args[2] });',
    target,
    slow,
    PASSPHRASE,
  );

  assertContents(id, current);
  await restore(target, backup, answer());
  assertContents(id, original);
  assert.doesNotMatch(databases(id), /backup_restore/);
});

test('a backup is a new file that shows nothing of the data or the passphrase', async () => {
  const before = backupsIn(target);
  const paths = await Promise.all([backUp(target), backUp(target)]);

  assert.equal(backupsIn(target).length, before.length + 2);
  assert.notEqual(paths[0], paths[1]);
  for (const path of paths) {
    assert.match(path, /[\\/]\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d(_\d)?\.dump\.asc$/);
    const bytes = Buffer.from(readFileSync(path, 'latin1').split('\n\n')[1], 'base64');
    assert.ok(bytes.length > 10_000);
    assert.ok(!bytes.includes('PGDMP') && !bytes.includes('review'));
  }
  for (const file of [target.publicKey, join(target.folder, 'private-key.asc')]) {
    assert.ok(!readFileSync(file, 'utf8').includes(PASSPHRASE));
  }
});

test('the private key is locked, does not expire and names nobody', () => {
  const privateKey = readFileSync(join(target.folder, 'private-key.asc'));
  const lines = inGpg('gpg --show-keys --with-colons', privateKey)
    .split('\n')
    .map((line) => line.split(':'));
  const keys = lines.filter(([kind]) => /^(sec|ssb)$/.test(kind));

  assert.equal(keys.length, 2);
  for (const key of keys) assert.equal(key[6], '');
  assert.deepEqual(
    lines.filter(([kind]) => kind === 'uid').map((uid) => uid[9]),
    ['Site backups'],
  );
  assert.equal(inGpg('gpg --list-packets', privateKey).match(/v4 protected/g).length, 2);
  assert.match(readFileSync(target.publicKey, 'utf8'), /^-----BEGIN PGP PUBLIC KEY BLOCK-----/);
});

for (const [name, damage, passphrase, message] of [
  ['a wrong passphrase', (backup) => backup, 'not the passphrase', /Wrong passphrase/],
  ['an empty passphrase', (backup) => backup, '', /Wrong passphrase/],
  [
    'a file cut short',
    (backup) => backup.subarray(0, backup.length / 2),
    PASSPHRASE,
    /not be read/,
  ],
  [
    'a file changed near its end',
    (backup) => {
      const at = backup.length - 200;
      backup[at] = backup[at] === 65 ? 66 : 65;
      return backup;
    },
    PASSPHRASE,
    /not be read/,
  ],
  ['a file that is no backup', () => Buffer.from('Fake'), PASSPHRASE, /not be read/],
  ['an empty file', () => Buffer.alloc(0), PASSPHRASE, /not be read/],
]) {
  test(`${name} changes nothing`, async () => {
    const file = join(files, 'damaged.dump.asc');
    writeFileSync(file, damage(readFileSync(await backUp(target))));
    query(id, `INSERT INTO review (name) VALUES ('Fake later');`);
    const current = contents(id);
    const names = databases(id);

    await assert.rejects(restore(target, file, answer(passphrase)), message);

    assertContents(id, current);
    assert.equal(databases(id), names);
  });
}

test('refuses to restore while the backend runs or the database is in use', async () => {
  const backup = await backUp(target);
  const before = backupsIn(target);
  const server = createServer().listen(0, 'localhost');
  await new Promise((resolve) => server.on('listening', resolve));
  const { port } = server.address();
  await assert.rejects(
    restore({ ...target, backendPort: port }, backup, answer()),
    /Something is running on port/,
  );
  server.close();

  const client = ['exec', '-i', id, 'psql', '-U', 'someone', 'site'];
  const session = spawn('docker', client, { stdio: ['pipe', 'pipe', 'ignore'] });
  session.stdin.write("SELECT 'connected';\n");
  await new Promise((resolve) => session.stdout.once('data', resolve));
  await assert.rejects(restore(target, backup, answer()), /using the database/);
  assert.deepEqual(backupsIn(target), before);

  // One that connects after the first check.
  session.stdin.end();
  await new Promise((resolve) => session.on('exit', resolve));
  const current = contents(id);
  const late = [];
  const ask = () => {
    late.push(spawn('docker', client, { stdio: ['pipe', 'pipe', 'ignore'] }));
    return PASSPHRASE;
  };
  await assert.rejects(restore(target, backup, { ask }), /using the database/);
  late[0].stdin.end();
  await new Promise((resolve) => late[0].on('exit', resolve));
  assertContents(id, current);
});

test('a failed backup leaves no file', async () => {
  const before = backupsIn(target);
  const inside = (script) => ({ ...target, exec: ['exec', '-i', id, 'env', ...script] });

  await assert.rejects(backUp(inside(['POSTGRES_DB=missing'])), ({ message }) => {
    assert.match(message, /"missing" does not exist/);
    assert.doesNotMatch(message, /gpg-agent/);
    return true;
  });
  await assert.rejects(backUp({ ...target, exec: ['exec', '-i', 'no-such-container'] }));
  // Ends well, after writing too little.
  await assert.rejects(backUp(inside(['echo'])), /incomplete/);

  assert.deepEqual(backupsIn(target), before);
});

test(
  'a failed backup removes its file even if another program holds it for a moment',
  { skip: process.platform !== 'win32' && 'only Windows refuses to remove an open file' },
  async () => {
    const before = backupsIn(target);
    const backup = backUp(
      through('until [ -e /tmp/fail ]; do sleep 0.1; done; echo why >&2; exit 1'),
    );
    const failed = assert.rejects(backup, /^Error: why$/);
    await until(() => backupsIn(target).length > before.length);
    const partial = join(
      target.folder,
      backupsIn(target).find((name) => !before.includes(name)),
    );
    const hold = `$file = [IO.File]::Open('${partial}', 'Open', 'Read', 'ReadWrite'); 'held'; [Console]::ReadLine()`;
    const holder = spawn('powershell', ['-NoProfile', '-Command', hold]);
    await new Promise((resolve) => holder.stdout.once('data', resolve));

    inDatabase(id, 'touch /tmp/fail');
    await sleep(1000);
    holder.stdin.end('\n');

    await failed;
    assert.deepEqual(backupsIn(target), before);
  },
);

test('refuses to back up without a matching pair of keys', async () => {
  const other = newTarget(id);
  await assert.rejects(backUp(other), /not set up on this machine/);
  await setUp(other);
  await assert.rejects(backUp({ ...target, folder: other.folder }), /does not belong/);
  await assert.rejects(
    backUp({ ...target, folder: files.replaceAll('\\', '/') }),
    /private key is missing/,
  );
  assert.deepEqual(backupsIn(other), []);
});

test('setup never replaces a key', async () => {
  const privatePath = join(target.folder, 'private-key.asc');
  const keys = () => [target.publicKey, privatePath].map((path) => readFileSync(path, 'utf8'));
  const original = keys();

  await assert.rejects(setUp(target), /already set up/);
  const emptyFolder = newTarget(id).folder;
  await assert.rejects(setUp({ ...target, folder: emptyFolder }), /private key is missing/);
  assert.deepEqual(readdirSync(emptyFolder), []);

  rmSync(target.publicKey);
  await assert.rejects(setUpKeys(target, answer('not the passphrase')), /Wrong passphrase/);
  await assert.rejects(backUp(target), /not set up on this machine/);
  assert.equal(await setUpKeys(target, answer()), 'put back');
  assert.deepEqual(keys(), original);
});

test('setup creates no key beside backups whose key is missing', async () => {
  const synced = newTarget(id);
  copyFileSync(await backUp(target), join(synced.folder, '2026-01-01_10-00-00.dump.asc'));

  await assert.rejects(
    setUpKeys(synced, { ask: unasked, askNew: unasked }),
    /not their private key/,
  );
  assert.equal(backupsIn(synced).length, 1);
});

test('only `test`, in any case, means the test database, and nothing unknown is ignored', () => {
  for (const args of [['test'], ['TEST']]) assert.ok(chooseTarget({ args }).target.isTest);
  const restoring = chooseTarget({ takesFile: true, args: ['Test', 'x'] });
  assert.ok(restoring.target.isTest);
  assert.equal(restoring.file, 'x');

  for (const args of [['tset'], ['-test'], [''], ['test', 'x'], ['x', 'test']]) {
    assert.throws(() => chooseTarget({ args }), /Unknown argument/);
  }
  for (const args of [[], ['test'], ['tset', 'x'], ['test', 'x', 'y']]) {
    assert.throws(() => chooseTarget({ takesFile: true, args }), /Name one backup/);
  }
});

test('does not trust a private key without a passphrase', async () => {
  const swapped = newTarget(id);
  const create = `
    gpg --batch --quiet --passphrase '' --quick-generate-key swapped default default never
    gpg --batch --armor --export-secret-keys`;
  writeFileSync(join(swapped.folder, 'private-key.asc'), inGpg(create));

  await assert.rejects(setUpKeys(swapped, answer()), /not locked with a passphrase/);
});

test('refuses when the backend would use another database than the one backed up', () => {
  const { backendPort, folder } = personalTarget({ BACKUP_DIR: '/x', POSTGRES_PORT: '5432' });
  assert.deepEqual([backendPort, folder], [8080, '/x']);
  assert.equal(personalTarget({ PORT: '9999' }).backendPort, 9999);
  for (const settings of [
    { SPRING_DATASOURCE_URL: 'jdbc:postgresql://localhost:5433/test' },
    { POSTGRES_PORT: '5433' },
    { POSTGRES_HOST: 'db.invalid' },
  ]) {
    assert.throws(() => personalTarget(settings), /another database/);
  }
});

test('accepts only a folder that exists outside the repo', () => {
  const check = (folder) => () => backupFolder({ folder });
  const repo = root.replaceAll('\\', '/');
  assert.throws(check(undefined), /not set/);
  assert.throws(check(''), /not set/);
  assert.throws(check('C:\\users\\x'), /instead of/);
  assert.throws(check('backups'), /full path/);
  assert.throws(check(`${files.replaceAll('\\', '/')}/missing`), /does not exist/);
  assert.throws(check(repo), /outside the repo/);
  assert.throws(check(`${repo}/docs`), /outside the repo/);
  assert.throws(check(join(repo, '..').replaceAll('\\', '/')), /outside the repo/);
  assert.equal(check(target.folder)(), target.folder);
});

test('leaves nothing of gpg in the database container, and PostgreSQL undisturbed', () => {
  assert.equal(
    inDatabase(id, 'ls /dev/shm | grep gpg || true; ps -eo comm | grep gpg || true'),
    '',
  );
  const logs = spawnSync('docker', ['logs', id], { encoding: 'utf8' }).stderr;
  assert.doesNotMatch(logs, /untracked child process|crash|reinitializing/);
});
