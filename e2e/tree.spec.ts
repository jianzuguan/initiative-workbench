// The tree: initiatives, sessions, drag and drop, repos, features, branches, worktrees and directions.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createSession, expect, shots, test } from './fixtures.ts';

test('the shell shows four panels, the tree above the inbox', async ({ page }) => {
  await page.goto('/');
  for (const panel of ['tree', 'inbox', 'conversation', 'composer']) {
    await expect(page.getByTestId(`panel-${panel}`)).toBeVisible();
  }
  await expect(page.getByText('Connected')).toBeVisible();
  // Herdr-style layout: the tree sits above the inbox in the left column.
  const tree = await page.getByTestId('panel-tree').boundingBox();
  const inbox = await page.getByTestId('panel-inbox').boundingBox();
  expect(inbox?.y).toBeGreaterThan(tree?.y ?? Number.POSITIVE_INFINITY);
  expect(Math.abs((inbox?.x ?? 0) - (tree?.x ?? 1e6))).toBeLessThan(2);
});

test('an initiative holds sessions, features, branches with worktrees, and directions', async ({ page, server }) => {
  await createSession(server.url, 'loose');
  await page.goto('/');

  // Make an initiative in place, then start a session inside it.
  await page.getByRole('button', { name: 'New initiative' }).click();
  await page.getByLabel('New initiative name').fill('E2E initiative');
  await page.getByLabel('New initiative name').press('Enter');
  const initiative = page.getByRole('treeitem').filter({ hasText: 'E2E initiative' });
  await initiative.hover();
  await page.getByRole('button', { name: 'New session in E2E initiative' }).click();
  await expect(page.getByRole('treeitem', { level: 2, selected: true })).toBeVisible();

  // Drag the API-made session out of Unsorted into the initiative; Unsorted disappears once empty.
  const loose = page.getByRole('treeitem').filter({ has: page.getByText('loose', { exact: true }) });
  await loose.dragTo(initiative);
  await expect(page.getByRole('treeitem', { name: 'Unsorted' })).toHaveCount(0);
  await expect(loose).toHaveAttribute('aria-level', '2');

  // Register a repo, add a feature, and put a branch on it: it shows with no PR yet.
  await page.getByRole('button', { name: 'Add repo' }).click();
  await page.getByLabel('Repo folder, e.g. /home/me/code/app').fill(server.repoDir);
  await page.getByLabel('Repo folder, e.g. /home/me/code/app').press('Enter');
  await initiative.hover();
  await page.getByRole('button', { name: 'New feature in E2E initiative' }).click();
  await page.getByLabel('New feature name').fill('E2E feature');
  await page.getByLabel('New feature name').press('Enter');
  const feature = page.getByRole('treeitem').filter({ hasText: 'E2E feature' });
  await feature.hover();
  await page.getByRole('button', { name: 'Add branch to E2E feature' }).click();
  await page.getByLabel('Branch name').fill('e2e/branch');
  await page.getByLabel('Branch name').press('Enter');
  const branch = page.getByRole('treeitem').filter({ hasText: 'e2e/branch' });
  await expect(branch.getByText('no PR')).toBeVisible();
  await expect(branch).toHaveAttribute('aria-level', '3');

  // Its own worktree, made by the app; closing it previews what happens, then deletes the folder.
  await branch.hover();
  await page.getByRole('button', { name: 'Create worktree for e2e/branch' }).click();
  await branch.hover();
  await page.getByRole('button', { name: 'Close workspace e2e/branch' }).click();
  const closeDialog = page.getByRole('dialog', { name: 'Close workspace: e2e/branch' });
  await expect(closeDialog.getByText('Deletes the folder', { exact: false })).toBeVisible();
  expect(existsSync(join(server.home, 'data', 'initiative-workbench', 'worktrees'))).toBe(true);
  await closeDialog.screenshot({ path: join(shots, 'close-workspace.png') });
  await closeDialog.getByRole('button', { name: 'Close workspace' }).click();
  await expect(closeDialog).toHaveCount(0);
  await branch.hover();
  await expect(page.getByRole('button', { name: 'Create worktree for e2e/branch' })).toBeVisible();
  const worktrees = execFileSync('git', ['worktree', 'list'], { cwd: server.repoDir, encoding: 'utf8' });
  expect(worktrees.trim().split('\n')).toHaveLength(1);

  // A second way to go: a direction holds its own features; choosing it marks it.
  await initiative.hover();
  await page.getByRole('button', { name: 'New direction in E2E initiative' }).click();
  await page.getByLabel('New direction name').fill('E2E direction');
  await page.getByLabel('New direction name').press('Enter');
  const direction = page.getByRole('treeitem').filter({ hasText: 'E2E direction' });
  await expect(direction.getByText('exploring')).toBeVisible();
  await expect(direction).toHaveAttribute('aria-level', '2');
  await direction.hover();
  await page.getByRole('button', { name: 'Choose E2E direction' }).click();
  await expect(direction.getByText('chosen')).toBeVisible();
  await direction.hover();
  await page.getByRole('button', { name: 'New feature in E2E direction' }).click();
  await page.getByLabel('New feature name').fill('Direction feature');
  await page.getByLabel('New feature name').press('Enter');
  await expect(page.getByRole('treeitem').filter({ hasText: 'Direction feature' })).toHaveAttribute('aria-level', '3');
  await page.mouse.move(0, 0);
  await page.getByTestId('panel-tree').screenshot({ path: join(shots, 'directions.png') });
});
