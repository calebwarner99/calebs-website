// Encrypted backups of a database that runs in a container, and restoring them. pg_dump and gpg run inside
// containers, from the PostgreSQL image. See "Backups" in README.md.
//
// A target says which database and which files: see targets.mjs. Its `exec` is the start of the docker
// arguments that run a program in the database's container, with input.
//
// Secrets reach a container only on standard input. Other programs can read arguments and environments.
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { open, readFile, rename, rm } from 'node:fs/promises';
import { connect } from 'node:net';
import { isAbsolute, join, relative } from 'node:path';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { pipeline } from 'node:stream/promises';

export const root = join(import.meta.dirname, '../..');

const PRIVATE_KEY = 'private-key.asc';
const BACKUP = '.dump.asc';
const END_OF_BACKUP = '-----END PGP MESSAGE-----\n';

// Two databases exist only while restoring: the backup on its way in, and the replaced data on its way out.
const INCOMING = 'backup_restore_incoming';
const OUTGOING = 'backup_restore_outgoing';

const IN_USE =
  'Something is using the database, probably the backend. Stop the Site and close any other database ' +
  'tool, then try again.';

// gpg says this whenever it is told not to start its agent.
const NO_AGENT = /^gpg: no gpg-agent running in this session\r?\n/gm;

const GPG = 'gpg --batch --quiet --pinentry-mode loopback';

// Starts every script that runs gpg. Its files stay in the container's memory and are removed at the end.
const PREPARE = `
set -euo pipefail
GNUPGHOME=$(mktemp -d /dev/shm/gpg.XXXXXX)
export GNUPGHOME
trap 'rm -rf "$GNUPGHOME"' EXIT
`;

/** Runs docker, and returns what `output` makes of the stream it writes: by default, the text. */
export async function docker(args, { input = [], output = text, minutes } = {}) {
  const child = spawn('docker', args, { cwd: root, windowsHide: true });
  const stop = () => {
    child.kill();
    // What docker started can outlive it and hold these open.
    child.stdout.destroy();
    child.stderr.destroy();
  };
  let timedOut = false;
  const timer =
    minutes &&
    setTimeout(() => {
      timedOut = true;
      stop();
    }, minutes * 60_000);

  const [exit, received, errors] = await Promise.allSettled([
    new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('exit', resolve);
    }),
    output(child.stdout).catch((error) => {
      stop();
      throw error;
    }),
    text(child.stderr),
    // Docker can stop before it has read everything. Its exit status says whether that matters.
    pipeline(Readable.from(input), child.stdin),
  ]);
  clearTimeout(timer);

  if (exit.status === 'rejected') {
    throw new Error(`Docker did not run: ${exit.reason.message}. Is it installed?`);
  }
  if (timedOut) throw new Error(`Docker did not finish in ${minutes} minutes.`);
  // First, because a full disk also makes docker fail, without saying why.
  if (received.status === 'rejected') throw received.reason;
  if (exit.value !== 0) {
    throw new Error(
      errors.value?.replace(NO_AGENT, '').trim() || `docker ended with status ${exit.value}.`,
    );
  }
  return received.value;
}

/** Runs a bash script with gpg in a container of its own, with no network and nothing kept or logged. */
function runGpg(script, args, input, output) {
  // The agent remembers no passphrase. s2k-count makes each guess at the passphrase slower.
  const agent = `printf '%s\\n' 'default-cache-ttl 0' 'max-cache-ttl 0' 's2k-count 65011712' > "$GNUPGHOME/gpg-agent.conf"`;
  const container =
    'run --rm -i --network none --log-driver none --tmpfs /var/lib/postgresql --entrypoint bash';
  return docker(
    [...container.split(' '), 'postgres:18', '-c', PREPARE + agent + script, 'bash', ...args],
    {
      input,
      output,
    },
  );
}

/** Runs SQL as the database's owner. :"db" is the target's database. */
function sql(target, statements) {
  const psql =
    'psql -X -q -t -A -v ON_ERROR_STOP=1 -v db="$POSTGRES_DB" -U "$POSTGRES_USER" -d template1';
  return docker([...target.exec, 'sh', '-c', psql], { input: [statements] });
}

/** Creates a file that has its name only once it is complete. Fails with EEXIST rather than replace one. */
async function createFile(path, write) {
  const partial = `${path}.partial`;
  const file = await open(partial, 'wx+', 0o600);
  try {
    // Checked while holding the partial file, so that no other run can create it in between.
    if (existsSync(path)) {
      throw Object.assign(new Error(`${path} already exists.`), { code: 'EEXIST' });
    }
    await write(file);
    await file.sync();
    await file.close();
    await rename(partial, path);
  } catch (error) {
    await file.close().catch(() => {});
    // Virus scanners and sync programs can lock it for a moment. Retries need `recursive`, even for a file.
    // If it stays, its name says that it is incomplete, and why it is there matters more.
    await rm(partial, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 }).catch(
      () => {},
    );
    throw error;
  }
}

function contains(folder, path) {
  const way = relative(folder, path);
  return !isAbsolute(way) && way.split(/[\\/]/)[0] !== '..';
}

/** Returns the backup folder, after checking that it can be one. */
export function backupFolder({ folder }) {
  if (!folder) throw new Error('BACKUP_DIR is not set in .env.');
  // The backend reads .env too, and there a backslash starts an escape: C:\users would stop it.
  if (folder.includes('\\')) throw new Error('Write BACKUP_DIR with / instead of \\.');
  if (!isAbsolute(folder)) {
    throw new Error(`BACKUP_DIR must be a full path, such as C:/Backups. It is: ${folder}`);
  }
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`The folder in BACKUP_DIR does not exist: ${folder}`);
  }
  const [real, repo] = [folder, root].map((path) => realpathSync.native(path));
  if (contains(repo, real) || contains(real, repo)) {
    throw new Error(`BACKUP_DIR must be outside the repo, and not hold it. It is: ${folder}`);
  }
  return folder;
}

export function hasKeys(target) {
  return existsSync(target.publicKey) && existsSync(join(backupFolder(target), PRIVATE_KEY));
}

function readPrivateKey(target) {
  const path = join(backupFolder(target), PRIVATE_KEY);
  if (!existsSync(path)) {
    throw new Error(`The private key is missing: ${path}. Without it, no backup can be restored.`);
  }
  return readFile(path);
}

/** Proves that the passphrase unlocks the private key, and returns the public key that belongs to it. */
async function unlock(privateKey, passphrase) {
  // An unlocked private key would accept any passphrase. It is not one that setup made.
  const script = `
head -c "$1" | ${GPG} --import || { echo 'The private key is damaged.' >&2; exit 1; }
gpg-connect-agent 'keyinfo --list' /bye > "$GNUPGHOME/keys"
awk '$2 == "KEYINFO" { keys++; if ($8 == "P") locked++ } END { exit !keys || keys != locked }' "$GNUPGHOME/keys" ||
  { echo 'The private key is not locked with a passphrase, so it is not to be trusted.' >&2; exit 1; }
${GPG} --armor --export > "$GNUPGHOME/public.asc"
echo sample | ${GPG} --encrypt --recipient-file "$GNUPGHOME/public.asc" > "$GNUPGHOME/sample"
${GPG} --passphrase-fd 0 --decrypt "$GNUPGHOME/sample" > /dev/null 2>&1 ||
  { echo 'Wrong passphrase.' >&2; exit 1; }
cat "$GNUPGHOME/public.asc"
`;
  return runGpg(script, [String(privateKey.length)], [privateKey, `${passphrase}\n`]);
}

/**
 * Creates the key pair, or puts back a missing public key. Returns which: 'created' or 'put back'.
 * askNew and ask return a passphrase, for a new key and for the existing one.
 */
export async function setUpKeys(target, { askNew, ask }) {
  const folder = backupFolder(target);
  const privatePath = join(folder, PRIVATE_KEY);
  const hasPublic = existsSync(target.publicKey);
  if (existsSync(privatePath)) {
    if (hasPublic) {
      throw new Error('Backups are already set up. Setup never replaces keys, so nothing changed.');
    }
    const publicKey = await unlock(await readPrivateKey(target), await ask());
    await savePublicKey(target, publicKey);
    return 'put back';
  }
  if (hasPublic) {
    throw new Error(
      `This machine has a public key, but its private key is missing: ${privatePath}. If the backup ` +
        'folder moved, correct BACKUP_DIR or move the private key there too. Setup never replaces keys, ' +
        `so nothing changed. Only if the private key is lost: set BACKUP_DIR to a new, empty folder, delete ` +
        `${target.publicKey} and run setup again. Keep the old backups, in case the key turns up: ` +
        'nothing else can open them.',
    );
  }

  // A new key could not open them, and its file would clash with theirs when that arrives.
  if (readdirSync(folder).some((name) => name.includes(BACKUP))) {
    throw new Error(
      `${folder} holds backups, but not their private key: ${PRIVATE_KEY}. If the folder is still being ` +
        'copied or synced, wait until the key is there, then run setup again. If the key is lost, choose ' +
        'an empty folder. Nothing was created.',
    );
  }

  const passphrase = await askNew();
  // gpg reads one line for each of the two steps.
  const script = `
${GPG} --passphrase-fd 0 --quick-generate-key 'Site backups' default default never
${GPG} --passphrase-fd 0 --armor --export-secret-keys
`;
  const privateKey = Buffer.from(await runGpg(script, [], [`${passphrase}\n${passphrase}\n`]));
  // Before anything is saved, this also proves that the pair works.
  const publicKey = await unlock(privateKey, passphrase);
  // If this stops between the two, the next setup puts back the public key.
  await createFile(privatePath, (file) => file.writeFile(privateKey));
  await savePublicKey(target, publicKey);
  return 'created';
}

/** Only for a key that `unlock` returned: anyone who can change the backup folder can swap the private key. */
function savePublicKey(target, publicKey) {
  return createFile(target.publicKey, (file) => file.writeFile(publicKey));
}

function timestamp(date) {
  const pad = (number) => String(number).padStart(2, '0');
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
  return `${day}_${[date.getHours(), date.getMinutes(), date.getSeconds()].map(pad).join('-')}`;
}

/** Backs up the database to a new file, and returns its path. The dump leaves the container encrypted. */
export async function backUp(target, note = '') {
  const folder = backupFolder(target);
  if (!existsSync(target.publicKey)) {
    throw new Error('Backups are not set up on this machine: the public key is missing.');
  }
  const publicKey = await readFile(target.publicKey);
  const privateKey = await readPrivateKey(target);
  // The folder's private key is only compared: a backup it cannot open would be useless. gpg must
  // not start its agent here: PostgreSQL would adopt it, take its end for a crash and restart.
  const script = `
head -c "$1" > "$GNUPGHOME/public.asc"
head -c "$2" > "$GNUPGHOME/private.asc"
fingerprint() { ${GPG} --no-autostart --show-keys --with-colons "$1" | awk -F: '$1 == "fpr" { print $10 }'; }
public=$(fingerprint "$GNUPGHOME/public.asc")
private=$(fingerprint "$GNUPGHOME/private.asc")
[ -n "$public" ] && [ "$public" = "$private" ] ||
  { echo "This machine's public key does not belong to the private key in the backup folder." >&2; exit 1; }
pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB" |
  ${GPG} --no-autostart --armor --compress-algo none --encrypt --recipient-file "$GNUPGHOME/public.asc"
`;
  const write = async (file) => {
    const lengths = [publicKey.length, privateKey.length].map(String);
    await docker([...target.exec, 'bash', '-c', PREPARE + script, 'bash', ...lengths], {
      input: [publicKey, privateKey],
      output: (stream) => file.writeFile(stream),
      minutes: 5,
    });
    const { size } = await file.stat();
    const end = Buffer.alloc(END_OF_BACKUP.length);
    await file.read(end, 0, end.length, Math.max(0, size - end.length));
    if (end.toString() !== END_OF_BACKUP) throw new Error('The backup came out incomplete.');
  };

  const name = timestamp(new Date()) + note;
  // Two backups can start in the same second.
  for (let copy = 1; ; copy++) {
    const path = join(folder, `${name}${copy > 1 ? `_${copy}` : ''}${BACKUP}`);
    try {
      await createFile(path, write);
      return path;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
}

function answers(port) {
  return new Promise((resolve) => {
    const socket = connect({ port, host: 'localhost' });
    const done = (answer) => {
      socket.destroy();
      resolve(answer);
    };
    socket.on('connect', () => done(true));
    socket.on('error', () => done(false));
  });
}

/** Refuses while the backend's port answers or anything is connected to the database. */
export async function requireUnused(target) {
  if (await answers(target.backendPort)) {
    throw new Error(
      `Something is running on port ${target.backendPort}, probably the backend. Stop the Site, then ` +
        'try again.',
    );
  }
  const sessions = await sql(
    target,
    `SELECT count(*) FROM pg_stat_activity
     WHERE datname = :'db' AND backend_type = 'client backend' AND pid <> pg_backend_pid();`,
  );
  if (sessions.trim() !== '0') throw new Error(IN_USE);
}

/**
 * How many rows were ever written in the database, by sessions that ended. It can also grow by itself, when
 * PostgreSQL updates its statistics, so a difference only means that the data may have changed.
 */
const ROWS_WRITTEN = `SELECT tup_inserted + tup_updated + tup_deleted FROM pg_stat_database`;

/**
 * Swaps the databases at once or not at all, and only if nothing was written since `rowsWritten`. Once
 * renamed, nobody can connect until the end, and renaming fails while anybody is connected.
 */
async function swap(target, rowsWritten) {
  const outcome = await sql(
    target,
    `BEGIN;
     ALTER DATABASE :"db" RENAME TO ${OUTGOING};
     ALTER DATABASE ${INCOMING} RENAME TO :"db";
     SELECT (${ROWS_WRITTEN} WHERE datname = '${OUTGOING}') = ${rowsWritten} AS unchanged \\gset
     \\if :unchanged
       COMMIT;
     \\else
       ROLLBACK;
       \\echo changed
     \\endif`,
  ).catch(async (error) => {
    // It can have been committed all the same, if only the answer got lost.
    if (await isSwapped(target)) return '';
    throw error;
  });
  if (outcome.trim()) {
    throw new Error(
      "The current data may have changed during the restore (PostgreSQL's own upkeep can also cause " +
        'this). Make sure the Site is stopped, then try again.',
    );
  }
}

async function isSwapped(target) {
  const found = await sql(
    target,
    `SELECT count(*) FROM pg_database WHERE datname = '${INCOMING}';`,
  ).catch((cause) => {
    throw Object.assign(
      new Error(
        'The database stopped answering in the last step, so the data may be replaced or not.',
        {
          cause,
        },
      ),
      { isUnclear: true },
    );
  });
  return found.trim() === '0';
}

/**
 * Replaces the whole database with a backup, after backing up the current data. Returns the path of that
 * backup. The current database is used until the last step, so an error means that nothing was replaced,
 * unless it has `isUnclear`.
 */
export async function restore(target, file, { ask, say = () => {} }) {
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`There is no such file: ${file}`);
  }
  const privateKey = await readPrivateKey(target);
  await requireUnused(target);

  // First, because it can take any time, in which the data could change after it was backed up.
  const passphrase = await ask();
  const publicKey = await unlock(privateKey, passphrase);
  if (!existsSync(target.publicKey)) {
    await savePublicKey(target, publicKey);
    say('Put back the public key, which was missing on this machine.');
  }

  await requireUnused(target);
  const rowsWritten = (await sql(target, `${ROWS_WRITTEN} WHERE datname = :'db';`)).trim();
  say('Backing up the current data...');
  const previous = await backUp(target, '_before-restore');
  say(`The current data is in ${previous}`);

  say('Restoring...');
  // Left behind if an earlier restore was stopped, which can even still be loading.
  await sql(
    target,
    `DROP DATABASE IF EXISTS ${INCOMING} WITH (FORCE);
     DROP DATABASE IF EXISTS ${OUTGOING} WITH (FORCE);
     CREATE DATABASE ${INCOMING} TEMPLATE template0;`,
  );
  try {
    await load(target, file, privateKey, passphrase);
    await requireUnused(target);
    await swap(target, rowsWritten);
  } catch (error) {
    await sql(target, `DROP DATABASE IF EXISTS ${INCOMING} WITH (FORCE);`).catch(() => {});
    throw error;
  }
  // The restore is done. If this fails, the next one tries again.
  await sql(target, `DROP DATABASE IF EXISTS ${OUTGOING} WITH (FORCE);`).catch(() => {});
  return previous;
}

/** Decrypts a backup straight into the incoming database. */
async function load(target, file, privateKey, passphrase) {
  // The database's own login owns everything, whatever it was called where the backup was made.
  const command =
    'pg_restore --exit-on-error --single-transaction --no-owner --no-privileges ' +
    `-U "$POSTGRES_USER" -d ${INCOMING}`;
  const decrypt = `
head -c "$1" | ${GPG} --import
${GPG} --passphrase-fd 0 --decrypt
`;
  const input = async function* () {
    yield privateKey;
    yield `${passphrase}\n`;
    yield* createReadStream(file);
  };
  await runGpg(decrypt, [String(privateKey.length)], input(), (dump) =>
    docker([...target.exec, 'sh', '-c', command], { input: dump }),
  ).catch(({ message }) => {
    throw new Error(`The backup could not be read:\n${message}`);
  });
}
