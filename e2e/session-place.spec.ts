// Under the prompt box: the row that shows where a session works: its folder, git branch, context window and Claude session id.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createSession, expect, shots, test } from './fixtures.ts';

async function call<T>(url: string, method: string, path: string, body: unknown): Promise<T> {
  const response = await fetch(`${url}/api${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(response.ok).toBe(true);
  return (await response.json()) as T;
}

/** A session under a node whose folder is the test's git repo (on `main`). */
async function sessionInRepo(url: string, repoDir: string): Promise<string> {
  const node = await call<{ id: string }>(url, 'POST', '/nodes', { name: 'Payments' });
  await call(url, 'PATCH', `/nodes/${node.id}`, { cwd: repoDir });
  return (await call<{ id: string }>(url, 'POST', '/sessions', { title: 'chat', parentId: node.id })).id;
}

async function openChat(page: Page) {
  await page.goto('/');
  await page
    .getByRole('treeitem')
    .filter({ has: page.getByText('chat', { exact: true }) })
    .click();
}

async function send(page: Page, text: string) {
  await page.getByLabel('Message').fill(text);
  await page.getByLabel('Message').press('Control+Enter');
  await expect(page.getByTestId('final-answer').getByText(`You said: ${text}`)).toBeVisible();
}

test('shows folder, branch, context window and Claude session id, in that order, filling in as turns finish', async ({
  page,
  server,
}) => {
  const id = await sessionInRepo(server.url, server.repoDir);
  await openChat(page);
  // It sits under the prompt box, inside the composer.
  const place = page.getByTestId('panel-composer').getByTestId('session-place');
  await expect(place.getByRole('definition')).toHaveText([server.repoDir, 'main', 'no turns yet', 'not started']);
  await expect(place.getByTestId('session-place-folder')).toHaveText(server.repoDir);
  await expect(place.getByTestId('session-place-branch')).toHaveText('main');
  await expect(place.getByTestId('session-place-context')).toHaveText('no turns yet');
  await expect(place.getByTestId('session-place-id')).toHaveText('not started');
  await send(page, 'hello');
  // The fake engine names its sessions `fake-<workbench id>`, and each turn fills 12k of a 200k window.
  await expect(place.getByRole('definition')).toHaveText([server.repoDir, 'main', '12k / 200k · 6%', `fake-${id}`]);
  await send(page, 'again');
  await expect(place.getByTestId('session-place-context')).toHaveText('24k / 200k · 12%');
  await page.getByTestId('panel-composer').screenshot({ path: join(shots, 'session-place.png') });
});

test('follows the branch when the folder switches it, and shows a detached HEAD', async ({ page, server }) => {
  await sessionInRepo(server.url, server.repoDir);
  await openChat(page);
  const branch = page.getByTestId('session-place-branch');
  await expect(branch).toHaveText('main');
  // As an agent would during a turn: the next status change reads the branch again.
  execFileSync('git', ['switch', '-q', '-c', 'fix/refund-rounding'], { cwd: server.repoDir });
  await send(page, 'switched');
  await expect(branch).toHaveText('fix/refund-rounding');
  execFileSync('git', ['switch', '-q', '--detach'], { cwd: server.repoDir });
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: server.repoDir }).toString().trim();
  await send(page, 'detached');
  await expect(branch).toHaveText(`detached at ${commit}`);
});

test('says when the folder is not in a git repo', async ({ page, server }) => {
  await createSession(server.url, 'chat');
  await openChat(page);
  await expect(page.getByTestId('session-place-branch')).toHaveText('not a git repo');
});
