import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

const MINIMUM = 12;

/** Refuses a passphrase from a file or another program: it would have been saved or visible somewhere. */
export function requireTerminal() {
  if (!process.stdin.isTTY) {
    throw new Error('The passphrase must be typed in a terminal. Run this in PowerShell or cmd.');
  }
}

/** Asks for a passphrase in the terminal, without showing it. */
export function askPassphrase(question) {
  process.stdout.write(question);
  // readline handles keys such as Backspace. It would also echo, so its output goes nowhere.
  const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({
    input: process.stdin,
    output: nowhere,
    terminal: true,
    historySize: 0,
  });
  return new Promise((resolve, reject) => {
    // After an answer, the promise is settled and this does nothing.
    lines.on('close', () => {
      process.stdout.write('\n');
      reject(new Error('Stopped.'));
    });
    lines.on('SIGINT', () => lines.close());
    lines.on('line', (answer) => {
      resolve(answer);
      lines.close();
    });
  });
}

export async function askNewPassphrase() {
  const passphrase = await askPassphrase('New passphrase (it does not show while you type): ');
  if (passphrase.length < MINIMUM) {
    throw new Error(`Use at least ${MINIMUM} characters. Nothing was created.`);
  }
  if ((await askPassphrase('Type it again: ')) !== passphrase) {
    throw new Error('The two passphrases differ. Nothing was created.');
  }
  return passphrase;
}
