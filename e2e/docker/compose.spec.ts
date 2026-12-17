// Docker Compose: `docker compose up` with a fresh home, as the README describes. The image must be
// built first (`docker compose build`); `pnpm e2e:docker` runs this, and CI's e2e (docker-compose) job.
// It checks the server answers on this machine's loopback, runs as your user (files it writes are
// yours), reuses a Claude login already in ~/.claude, and opens terminals with git and gh at hand.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const repo = join(import.meta.dirname, '..', '..');
const shots = join(repo, 'test-results');

/** A port nobody is listening on, for the compose port. */
function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });
}

/** The first-time folders from docs/running.md, in a temp home, default settings and a repo. */
function makeHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'iw-docker-'));
  for (const dir of [
    '.claude',
    '.config/initiative-workbench',
    '.local/share/initiative-workbench',
    '.local/state/initiative-workbench',
    '.config/gh',
    'code/demo',
  ]) {
    mkdirSync(join(home, dir), { recursive: true });
  }
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = E2E\n\temail = e2e@example.com\n');
  writeFileSync(join(home, '.config/initiative-workbench/config.json'), '{}');
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: join(home, 'code/demo') });
  return home;
}

const home = makeHome();
const project = `iw-e2e-${process.pid}`;
let url = '';

function compose(...args: string[]) {
  const env = {
    ...process.env,
    HOME: home,
    IW_UID: String(process.getuid?.() ?? 1000),
    IW_GID: String(process.getgid?.() ?? 1000),
    IW_PORT: url ? new URL(url).port : '',
  };
  return execFileSync('docker', ['compose', '-f', join(repo, 'compose.yaml'), '-p', project, ...args], {
    env,
    encoding: 'utf8',
  });
}

test.beforeAll(async () => {
  url = `http://127.0.0.1:${await freePort()}`;
  compose('up', '-d', '--no-build');
  await expect
    .poll(
      () =>
        fetch(`${url}/api/health`).then(
          (response) => response.status,
          () => 0,
        ),
      { timeout: 30_000 },
    )
    .toBe(200);
});

test.afterAll(() => {
  if (!url) return;
  // Keep the server's log in the CI output when something failed.
  console.log(compose('logs', '--no-color'));
  compose('down');
});

test('the server answers on loopback and writes its data as your user', () => {
  const database = join(home, '.local/share/initiative-workbench/workbench.db');
  expect(statSync(database).uid).toBe(process.getuid?.());
  expect(compose('logs', '--no-color')).toContain(`data ${home}/.local/share/initiative-workbench`);
});

test('a Claude login already in ~/.claude is used, with no sign-in in the app', async () => {
  // The real engine (no session is started, so nothing is spent): /api/account asks Claude Code.
  const account = () => fetch(`${url}/api/account`).then((response) => response.json());
  await expect.poll(account).toMatchObject({ signedIn: false, canSignIn: true });
  writeFileSync(
    join(home, '.claude/.credentials.json'),
    JSON.stringify({
      claudeAiOauth: {
        accessToken: 'sk-ant-oat01-e2e',
        refreshToken: 'sk-ant-ort01-e2e',
        expiresAt: Date.UTC(2100, 0, 1),
        scopes: ['user:inference', 'user:profile'],
        subscriptionType: 'max',
      },
    }),
  );
  await expect.poll(account).toMatchObject({ signedIn: true, method: 'claude.ai' });
});

test('a terminal opens as your user, with your HOME, git and gh', async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'New terminal' }).click();
  const screen = page.getByTestId('terminal-screen');
  await screen.click();
  await page.keyboard.type('echo "$(id -u)/$HOME/$(git config user.name)/$(gh --version | head -c 10)"');
  await page.keyboard.press('Enter');
  await expect(screen.getByText(`${process.getuid?.()}/${home}/E2E/gh version`, { exact: false }).last()).toBeVisible();
  await page.screenshot({ path: join(shots, 'docker-compose.png') });
});
