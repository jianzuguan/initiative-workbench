// The single definition of "done": `pnpm verify` (or `pnpm verify:quick` for the fast inner loop).
// Runs each check in order, stops at the first failure, and prints a one-line summary to paste in a PR.
import { spawnSync } from 'node:child_process';

const quick = process.argv.includes('--quick');
const steps = quick ? ['typecheck', 'lint', 'test'] : ['typecheck', 'lint', 'test', 'build', 'smoke'];
const results: string[] = [];
const started = Date.now();

for (const step of steps) {
  const stepStarted = Date.now();
  console.log(`\n▶ ${step}`);
  const { status } = spawnSync('pnpm', ['run', '--silent', step], { stdio: 'inherit' });
  const seconds = ((Date.now() - stepStarted) / 1000).toFixed(1);
  if (status !== 0) {
    console.error(`\nverify FAILED at ${step} (${seconds}s). Passed: ${results.join(', ') || 'none'}`);
    process.exit(status ?? 1);
  }
  results.push(`${step} ${seconds}s`);
}

console.log(
  `\nverify passed${quick ? ' (quick)' : ''}: ${results.join(', ')} — total ${((Date.now() - started) / 1000).toFixed(1)}s`,
);
