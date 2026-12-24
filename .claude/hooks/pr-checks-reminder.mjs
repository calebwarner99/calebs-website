// PreToolUse hook: stops the first `gh pr create` for each commit with a reminder about the local
// checks. The retry goes through. A reminder, not a gate, so any failure here lets the call pass.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REASON =
  'Did you run the local checks this change needs (the local-checks skill)? If none apply, say why. ' +
  'Say in the PR description which checks ran, or why none did. Then run the command again.';

// At the start of a command, so that text merely mentioning it does not count.
const CREATES_PR = /(^|[;&|\n]|\$\()\s*(\w+=\S*\s+)*gh(\.exe)?\s+pr\s+create(?![\w-])/;

const { tool_input: input, cwd } = JSON.parse(readFileSync(0, 'utf8'));
if (!CREATES_PR.test(input?.command ?? '')) process.exit(0);

const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const head = git('rev-parse', 'HEAD');
const asked = resolve(cwd, git('rev-parse', '--git-dir'), 'pr-checks-asked');

let commits = '';
try {
  commits = readFileSync(asked, 'utf8');
} catch {
  // Not asked about any commit yet.
}
if (commits.split('\n').includes(head)) process.exit(0);

appendFileSync(asked, `${head}\n`);
console.log(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: REASON,
    },
  }),
);
