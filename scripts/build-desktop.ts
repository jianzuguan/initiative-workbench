// `pnpm build:desktop`: builds the desktop app's installers for macOS (.dmg) and Windows (.msi and
// setup .exe) in one go, and downloads them to desktop/bundles/.
//
// Each needs its own operating system (Tauri builds for the machine it runs on), so the build runs on
// GitHub's macOS and Windows runners (.github/workflows/desktop-build.yml) at the commit your branch has
// on GitHub, and this script waits for it and fetches the result. Needs `gh`, signed in.
//
// `pnpm build:desktop --here [tauri build options]` builds for this machine only, with no GitHub
// (the workflow runs this on each runner).
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const workflow = 'desktop-build.yml';
const output = join(root, 'desktop', 'bundles');

function run(command: string, args: string[], cwd = root): void {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) {
    console.error(`\n${command} ${args.join(' ')} failed (exit ${result.status ?? result.signal}).`);
    process.exit(1);
  }
}

function read(command: string, args: string[]): string {
  const result = spawnSync(command, args, { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(result.stderr || `${command} ${args.join(' ')} failed.`);
    process.exit(1);
  }
  return result.stdout.trim();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function onGitHub(): Promise<void> {
  const branch = read('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  const head = read('git', ['rev-parse', 'HEAD']);
  const remote = spawnSync('git', ['ls-remote', 'origin', `refs/heads/${branch}`], { cwd: root, encoding: 'utf8' });
  const pushed = remote.stdout.split(/\s/)[0];
  if (pushed !== head) {
    console.error(
      `GitHub builds what ${branch} has on GitHub, which is not your HEAD. Push first: git push origin ${branch}`,
    );
    process.exit(1);
  }

  const since = Date.now();
  console.log(`Building the macOS and Windows apps on GitHub from ${branch} (${head.slice(0, 12)})…`);
  run('gh', ['workflow', 'run', workflow, '--ref', branch]);

  // The dispatch doesn't return the run's id: find the newest run of this workflow on this commit.
  let id = '';
  for (let tries = 0; !id && tries < 30; tries++) {
    await sleep(2000);
    const runs = JSON.parse(
      read('gh', [
        'run',
        'list',
        '--workflow',
        workflow,
        '--commit',
        head,
        '--event',
        'workflow_dispatch',
        '--json',
        'databaseId,createdAt',
        '--limit',
        '5',
      ]),
    ) as { databaseId: number; createdAt: string }[];
    id = String(runs.find((r) => Date.parse(r.createdAt) >= since - 60_000)?.databaseId ?? '');
  }
  if (!id) {
    console.error('The build did not show up on GitHub. See: gh run list --workflow desktop-build.yml');
    process.exit(1);
  }

  run('gh', ['run', 'watch', id, '--exit-status', '--interval', '15']);
  rmSync(output, { recursive: true, force: true });
  run('gh', ['run', 'download', id, '--dir', output]);
  console.log(`\nInstallers are in ${output}:`);
  for (const file of readdirSync(output, { recursive: true, encoding: 'utf8' })) {
    if (statSync(join(output, file)).isFile()) console.log(`  ${file}`);
  }
}

const args = process.argv.slice(2);
if (args[0] === '--here') {
  // `tauri build` with Tauri's CLI from node_modules, in desktop/ (where tauri.conf.json is).
  run('pnpm', ['exec', 'tauri', 'build', ...args.slice(1)], join(root, 'desktop'));
} else if (args.length === 0) {
  await onGitHub();
} else {
  console.error('Usage: pnpm build:desktop            (macOS and Windows, built on GitHub)');
  console.error('       pnpm build:desktop --here     (this machine only)');
  process.exit(2);
}
