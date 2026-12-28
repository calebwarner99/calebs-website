// Backs up a database. dev.cmd runs this before the backend starts, and the backend for POST /backups.
//   node scripts/backups/backup.mjs        the personal database, to BACKUP_DIR
//   node scripts/backups/backup.mjs test   the test database, to the temporary folder
import { backUp, hasKeys, setUpKeys } from './backups.mjs';
import { chooseTarget, TEST_PASSPHRASE } from './targets.mjs';

try {
  const { target } = chooseTarget();
  if (target.isTest && !hasKeys(target)) {
    const ask = () => TEST_PASSPHRASE;
    await setUpKeys(target, { askNew: ask, ask });
  }
  console.log(`Backed up to ${await backUp(target)}`);
} catch ({ message }) {
  console.error(`Backup failed. ${message}\nSee "Backups" in README.md.`);
  // At once, because a program that docker started may still be running after a timeout.
  process.exit(1);
}
