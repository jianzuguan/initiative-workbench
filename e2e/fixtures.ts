// Fixtures for the end-to-end specs. Each test gets its own server (fake engine, no tokens) in a
// fresh temp XDG home with a small git repo, and fails if the page logs an error.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test as base, expect } from '@playwright/test';

export { expect };

/** Where specs write the screenshots a PR can show as evidence. */
export const shots = join(import.meta.dirname, '..', 'test-results');

export type Server = {
  /** e.g. http://127.0.0.1:41234 */
  url: string;
  /** The temp home holding the XDG folders and `repoDir`. */
  home: string;
  /** A git repo with one commit on `main`. */
  repoDir: string;
  /** Stops the server and starts it again on the same data. */
  restart(): Promise<void>;
};

/** Starts the server on the data in `home`; resolves once it prints the address it listens on. */
export function startServer(home: string, extraEnv: Record<string, string> = {}) {
  const { ANTHROPIC_API_KEY: _, ...env } = process.env;
  const child = spawn(process.execPath, [join(import.meta.dirname, '..', 'packages/server/src/main.ts')], {
    env: { ...env, ...xdgFor(home), ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const url = new Promise<string>((resolve, reject) => {
    const onData = (chunk: Buffer) => {
      output += chunk;
      const match = output.match(/listening (http:\/\/\S+)/);
      if (match?.[1]) resolve(match[1]);
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('exit', (code) => reject(new Error(`server exited with ${code}:\n${output}`)));
  });
  return { child, url };
}

export function stopServer(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
  });
}

function xdgFor(home: string) {
  return {
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_DATA_HOME: join(home, 'data'),
    XDG_STATE_HOME: join(home, 'state'),
    XDG_CACHE_HOME: join(home, 'cache'),
  };
}

/** A fresh home: config for the fake engine on a free port, and a git repo to register. */
export function makeHome(): { home: string; repoDir: string } {
  const home = mkdtempSync(join(tmpdir(), 'iw-e2e-'));
  const repoDir = join(home, 'app');
  mkdirSync(repoDir);
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', ...args], { cwd: repoDir });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repoDir, 'README.md'), 'e2e\n');
  git('add', '.');
  git('commit', '-q', '-m', 'first');
  const config = join(xdgFor(home).XDG_CONFIG_HOME, 'initiative-workbench');
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, 'config.json'), JSON.stringify({ port: 0, engine: 'fake' }));
  return { home, repoDir };
}

type Fixtures = {
  server: Server;
  /** Console errors a test means to cause, such as a 401 before signing in. */
  expectedConsoleErrors: RegExp[];
};

export const test = base.extend<Fixtures>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern.
  server: async ({}, use) => {
    const { home, repoDir } = makeHome();
    let running = startServer(home);
    const server: Server = {
      url: await running.url,
      home,
      repoDir,
      async restart() {
        await stopServer(running.child);
        running = startServer(home);
        server.url = await running.url;
      },
    };
    await use(server);
    await stopServer(running.child);
  },
  baseURL: async ({ server }, use) => {
    await use(server.url);
  },
  expectedConsoleErrors: [[], { option: true }],
  // Every console error (unless expected) or uncaught exception on the page fails the test.
  page: async ({ page, expectedConsoleErrors }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      const text = m.text();
      if (m.type() === 'error' && !expectedConsoleErrors.some((pattern) => pattern.test(text))) errors.push(text);
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await use(page);
    expect(errors, 'errors on the page').toEqual([]);
  },
});

/** Makes a session over the API, as a script or another client would. */
export async function createSession(url: string, title: string): Promise<string> {
  const response = await fetch(`${url}/api/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  expect(response.ok).toBe(true);
  return ((await response.json()) as { id: string }).id;
}
