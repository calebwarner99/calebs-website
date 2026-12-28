// Replaces a whole database with a backup. On Windows: restore.cmd <file>
//   node scripts/backups/restore.mjs <file>        the personal database
//   node scripts/backups/restore.mjs test <file>   the test database
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { backupFolder, docker, restore } from './backups.mjs';
import { askPassphrase, requireTerminal } from './prompt.mjs';
import { chooseTarget, startDocker } from './targets.mjs';

try {
  const { target, file: name } = chooseTarget({ takesFile: true });
  // A name alone means a file in the backup folder.
  const folder = backupFolder(target);
  const file = existsSync(name) ? resolve(name) : resolve(folder, name);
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
} catch ({ message, isUnclear }) {
  const result = isUnclear
    ? 'Restore did not finish. Start the Site to see which data it has. The data from before is in the ' +
      'backup named above.'
    : 'Restore failed, and nothing was replaced.';
  console.error(`\n${result} ${message}\nSee "Backups" in README.md.`);
  process.exit(1);
}
