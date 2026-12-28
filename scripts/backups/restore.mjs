// Replaces a whole database with a backup. On Windows: restore.cmd <file>
//   node scripts/backups/restore.mjs <file>        the personal database
//   node scripts/backups/restore.mjs test <file>   the test database
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { backupFolder, docker, restore } from './backups.mjs';
import { askPassphrase, requireTerminal } from './prompt.mjs';
import { chooseTarget, startDocker } from './targets.mjs';

try {
  const { target, args } = chooseTarget();
  if (args.length !== 1) {
    throw new Error('Name one backup, in quotes if it has spaces: restore.cmd <file>');
  }
  // A name alone means a file in the backup folder.
  const folder = backupFolder(target);
  const file = existsSync(args[0]) ? resolve(args[0]) : resolve(folder, args[0]);
  requireTerminal();
  startDocker();
  await docker(target.start);

  const ask = () => {
    console.log(`
This replaces everything in the ${target.isTest ? 'test' : 'personal'} database with ${file}
Press Ctrl+C to stop.`);
    return askPassphrase('Passphrase (it does not show while you type): ');
  };
  const previous = await restore(target, file, { ask, say: console.log });
  console.log(`
Restored ${file}
To go back to the data from before: restore.cmd ${target.isTest ? 'test ' : ''}"${previous}"`);
} catch ({ message }) {
  console.error(
    `\nRestore failed, and nothing was replaced. ${message}\nSee "Backups" in README.md.`,
  );
  process.exit(1);
}
