import { execSync } from 'node:child_process';

/** Builds the UI as Cloudflare does, so that the tests never run on an old build. */
export default function build() {
  execSync('npx --no -- ng build', { cwd: '../ui', stdio: 'inherit' });
}
