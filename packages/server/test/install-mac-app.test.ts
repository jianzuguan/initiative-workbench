import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '../../../scripts/install-mac-app.sh');
const app = 'Initiative Workbench.app';

/** A folder of stand-in commands: `pnpm` "builds" the app into CARGO_TARGET_DIR and logs its arguments. */
function fakeTools(dir: string, { cargo = true, builds = true } = {}) {
  const bin = join(dir, 'bin');
  mkdirSync(bin, { recursive: true });
  const write = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  const bundle = `"$CARGO_TARGET_DIR/release/bundle/macos/${app}/Contents"`;
  write(
    'pnpm',
    `echo "$@" > "${dir}/pnpm-args"\n${builds ? `mkdir -p ${bundle} && echo new > ${bundle}/Info.plist` : ''}`,
  );
  write('node', `echo "$@" > "${dir}/node-args"`);
  if (cargo) write('cargo', 'exit 0');
  return bin;
}

function run(dir: string, bin: string) {
  return spawnSync('bash', [script], {
    encoding: 'utf8',
    env: {
      HOME: dir,
      PATH: `${bin}:/usr/bin:/bin`,
      IW_APPS_DIR: join(dir, 'Applications'),
      CARGO_TARGET_DIR: join(dir, 'target'),
    },
  });
}

describe('install-mac-app.sh', () => {
  it('builds the app here and replaces the one in Applications', () => {
    const dir = mkdtempSync(join(tmpdir(), 'iw-mac-app-'));
    const old = join(dir, 'Applications', app, 'Contents');
    mkdirSync(old, { recursive: true });
    writeFileSync(join(old, 'stale'), 'x');
    const result = run(dir, fakeTools(dir));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(readFileSync(join(dir, 'pnpm-args'), 'utf8').trim()).toBe('build:desktop --here --bundles app');
    expect(readFileSync(join(dir, 'Applications', app, 'Contents', 'Info.plist'), 'utf8')).toBe('new\n');
    expect(existsSync(join(old, 'stale'))).toBe(false);
    // Starting the server writes desktop.json, which tells the app how to start it and shut it down.
    expect(readFileSync(join(dir, 'node-args'), 'utf8')).toMatch(/\/background-cli\.ts start\n$/);
    expect(result.stdout).toContain(`Installed ${join(dir, 'Applications', app)}`);
  });

  it('without Rust, says how to get it and installs nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'iw-mac-app-'));
    const result = run(dir, fakeTools(dir, { cargo: false }));
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('building it needs Rust');
    expect(result.stdout).toContain('https://sh.rustup.rs');
    expect(existsSync(join(dir, 'pnpm-args'))).toBe(false);
    expect(existsSync(join(dir, 'Applications'))).toBe(false);
  });

  it('fails when the build leaves no app', () => {
    const dir = mkdtempSync(join(tmpdir(), 'iw-mac-app-'));
    const result = run(dir, fakeTools(dir, { builds: false }));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is missing');
    expect(existsSync(join(dir, 'Applications'))).toBe(false);
  });
});
