// Creates the key pair for backups, once. On Windows: setup-backups.cmd
//   node scripts/backups/setup-backups.mjs        for the personal database
//   node scripts/backups/setup-backups.mjs test   to try it out, with files in the temporary folder
import { backupFolder, setUpKeys } from './backups.mjs';
import { askNewPassphrase, askPassphrase, requireTerminal } from './prompt.mjs';
import { chooseTarget, startDocker } from './targets.mjs';

try {
  const { target } = chooseTarget();
  const folder = backupFolder(target);
  requireTerminal();
  startDocker();
  const result = await setUpKeys(target, {
    askNew: () => {
      console.log(`
This creates the keys for encrypted backups in ${folder}

Choose a passphrase. You need it to restore a backup, and nothing else.
WARNING: if you lose it, every backup is useless. Nobody can recover or reset it.
Save it in a password manager now, before you go on. It is not saved on this machine.
`);
      return askNewPassphrase();
    },
    ask: () => {
      console.log(`
${folder} already holds a private key. This puts its public key back on this machine.
`);
      return askPassphrase('Passphrase of that key: ');
    },
  });
  console.log(`
${result === 'created' ? 'Created the keys.' : 'Put back the public key.'}
  Private key, locked with the passphrase: ${folder}/private-key.asc
  Public key, which can only create backups: ${target.publicKey}
Keep the private key with the backups: they cannot be restored without it.
`);
} catch ({ message }) {
  console.error(`Setup failed. ${message}\nSee "Backups" in README.md.`);
  process.exit(1);
}
