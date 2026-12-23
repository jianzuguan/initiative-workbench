// The tree: generic nodes nested in nodes and chats, chats and terminals under any node, drag and
// drop, repos, git branches on a node, and worktrees.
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

test('the title bar starts a node at the top, and a chat or a terminal in Unsorted', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByTestId('panel-tree');
  // Three buttons and nothing else (the tree is empty, so no row buttons yet).
  await expect(panel.getByRole('button')).toHaveCount(3);

  await panel.getByRole('button', { name: 'New chat', exact: true }).click();
  await panel.getByRole('button', { name: 'New terminal', exact: true }).click();
  const unsorted = page.getByRole('treeitem', { name: 'Unsorted' });
  await expect(unsorted).toHaveAttribute('aria-level', '1');
  await expect(page.getByRole('treeitem', { level: 2 }).filter({ hasText: 'Chat' })).toBeVisible();
  await expect(page.getByRole('treeitem', { level: 2, selected: true }).filter({ hasText: 'Terminal' })).toBeVisible();

  await panel.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').press('Enter');
  await expect(page.getByRole('treeitem').filter({ hasText: 'New node' })).toHaveAttribute('aria-level', '1');
});

test('a node appears at once with a placeholder name, and nodes nest in nodes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').fill('E2E node');
  await page.getByLabel('Name for New node').press('Enter');
  const top = page.getByRole('treeitem').filter({ hasText: 'E2E node' });
  await expect(top).toHaveAttribute('aria-level', '1');

  // Escape keeps the placeholder name.
  await top.hover();
  await page.getByRole('button', { name: 'New node in E2E node' }).click();
  await page.getByLabel('Name for New node').press('Escape');
  const child = page.getByRole('treeitem').filter({ hasText: 'New node' });
  await expect(child).toHaveAttribute('aria-level', '2');

  await child.hover();
  await page.getByRole('button', { name: 'New node in New node' }).click();
  await page.getByLabel('Name for New node').fill('Nested node');
  await page.getByLabel('Name for New node').press('Enter');
  await expect(page.getByRole('treeitem').filter({ hasText: 'Nested node' })).toHaveAttribute('aria-level', '3');

  // Rename from the row menu.
  await top.hover();
  await page.getByRole('button', { name: 'More actions for E2E node' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByLabel('Name for E2E node').fill('Renamed node');
  await page.getByLabel('Name for E2E node').press('Enter');
  await expect(page.getByRole('treeitem').filter({ hasText: 'Renamed node' })).toHaveAttribute('aria-level', '1');
});

test('the row menu stays put while the pointer moves into it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').fill('Steady');
  await page.getByLabel('Name for New node').press('Enter');
  const more = page.getByRole('button', { name: 'More actions for Steady' });
  await page.getByRole('treeitem').filter({ hasText: 'Steady' }).hover();
  await more.click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const opened = await menu.boundingBox();

  // Move down off the row, step by step like a hand would, onto the last action.
  const last = page.getByRole('menuitem').last();
  const target = await last.boundingBox();
  if (!opened || !target) throw new Error('the menu has no box');
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 20 });

  // The button the menu hangs from is still there, so the menu hasn't moved and the action is under the pointer.
  await expect(more).toBeVisible();
  await expect(last).toBeFocused();
  await expect.poll(() => menu.boundingBox()).toEqual(opened);
  await page.screenshot({ path: join(shots, 'row-menu.png') });

  // Closing it away from the row hides the row's buttons again.
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await page.mouse.move(700, 400);
  await page.getByText('Connected').click();
  await expect(more).toBeHidden();
});

test('chats and terminals go under any node, and a chat can hold nodes', async ({ page, server }) => {
  await createSession(server.url, 'loose');
  await page.goto('/');
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').fill('Work');
  await page.getByLabel('Name for New node').press('Enter');
  const work = page.getByRole('treeitem').filter({ hasText: 'Work' });

  await work.hover();
  await page.getByRole('button', { name: 'New chat in Work' }).click();
  await expect(page.getByRole('treeitem', { level: 2, selected: true })).toBeVisible();

  await work.hover();
  await page.getByRole('button', { name: 'More actions for Work' }).click();
  await page.getByRole('menuitem', { name: 'New terminal' }).click();
  await expect(page.getByRole('treeitem', { level: 2, selected: true }).filter({ hasText: 'Terminal' })).toBeVisible();

  // Drag the API-made chat out of Unsorted into the node; Unsorted disappears once empty.
  const loose = page.getByRole('treeitem').filter({ has: page.getByText('loose', { exact: true }) });
  await loose.dragTo(work);
  await expect(page.getByRole('treeitem', { name: 'Unsorted' })).toHaveCount(0);
  await expect(loose).toHaveAttribute('aria-level', '2');

  await loose.hover();
  await page.getByRole('button', { name: 'More actions for loose' }).click();
  await page.getByRole('menuitem', { name: 'New node' }).click();
  await page.getByLabel('Name for New node').fill('Under the chat');
  await page.getByLabel('Name for New node').press('Enter');
  await expect(page.getByRole('treeitem').filter({ hasText: 'Under the chat' })).toHaveAttribute('aria-level', '3');
});

test('a node holds a git branch with its own worktree', async ({ page, server }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').fill('E2E node');
  await page.getByLabel('Name for New node').press('Enter');
  const node = page.getByRole('treeitem').filter({ hasText: 'E2E node' });

  // The app can't add a repo for now, so with none registered a node offers no branch.
  await node.hover();
  await page.getByRole('button', { name: 'More actions for E2E node' }).click();
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Add branch' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Add repo' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Registered over the API, a repo takes branches: one shows with no PR yet.
  const registered = await fetch(`${server.url}/api/repos`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: server.repoDir }),
  });
  expect(registered.ok).toBe(true);
  await page.reload();
  await node.hover();
  await page.getByRole('button', { name: 'More actions for E2E node' }).click();
  await page.getByRole('menuitem', { name: 'Add branch' }).click();
  await page.getByLabel('Branch name').fill('e2e/branch');
  await page.getByLabel('Branch name').press('Enter');
  const branch = page.getByRole('treeitem').filter({ hasText: 'e2e/branch' });
  await expect(branch.getByText('no PR')).toBeVisible();
  await expect(branch).toHaveAttribute('aria-level', '2');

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
  await page.mouse.move(0, 0);
  await page.getByTestId('panel-tree').screenshot({ path: join(shots, 'tree.png') });
});

test('clicking a node shows large buttons to start a chat or a terminal in it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').fill('Launch');
  await page.getByLabel('Name for New node').press('Enter');
  const launch = page.getByRole('treeitem').filter({ hasText: 'Launch' });

  // Picking the node selects it and fills the main panel with the two start buttons.
  await launch.getByRole('button', { name: 'Launch', exact: true }).click();
  await expect(launch).toHaveAttribute('aria-selected', 'true');
  const main = page.getByTestId('panel-node');
  await expect(main.getByRole('heading', { name: 'Launch' })).toBeVisible();
  await expect(page.getByTestId('panel-conversation')).toBeHidden();
  const choices = main.getByRole('group', { name: 'Start in Launch' });
  await expect(choices.getByRole('button', { name: /Start a chat/ })).toBeVisible();
  await expect(choices.getByRole('button', { name: /Start a terminal/ })).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: join(shots, 'node-start.png') });

  // Start a terminal: it goes under the node and opens.
  await choices.getByRole('button', { name: /Start a terminal/ }).click();
  await expect(page.getByRole('treeitem', { level: 2, selected: true }).filter({ hasText: 'Terminal' })).toBeVisible();
  await expect(page.getByTestId('panel-terminal')).toBeVisible();
  await expect(launch).toHaveAttribute('aria-selected', 'false');

  // Collapse the node, pick it again and start a chat: the node opens so the new chat's row shows, and the
  // keyboard lands in the prompt box.
  await launch.getByRole('button', { name: 'Collapse' }).click();
  await launch.getByRole('button', { name: 'Launch', exact: true }).click();
  await page.getByRole('button', { name: /Start a chat/ }).click();
  await expect(page.getByRole('treeitem', { level: 2, selected: true }).filter({ hasText: 'Chat' })).toBeVisible();
  await expect(launch).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('panel-conversation')).toBeVisible();
  await expect(page.getByLabel('Message')).toBeFocused();

  // An unsent prompt survives picking the node and coming back to the chat.
  await page.getByLabel('Message').fill('half-written prompt');
  await launch.getByRole('button', { name: 'Launch', exact: true }).click();
  await expect(page.getByTestId('panel-node')).toBeVisible();
  await page
    .getByRole('treeitem', { level: 2 })
    .filter({ hasText: 'Chat' })
    .getByRole('button', { name: /Chat/ })
    .click();
  await expect(page.getByLabel('Message')).toHaveValue('half-written prompt');

  // Send it, so the finished turn waits in the inbox, then start a terminal from the node. Opening the chat from the
  // inbox doesn't pull the keyboard into the prompt box again: only a chat just started does that.
  await page.getByRole('button', { name: 'Send' }).click();
  const review = page.getByTestId('panel-inbox').getByTestId('inbox-review');
  await expect(review).toHaveCount(1);
  await launch.getByRole('button', { name: 'Launch', exact: true }).click();
  await page.getByRole('button', { name: /Start a terminal/ }).click();
  await expect(page.getByTestId('panel-terminal')).toBeVisible();
  await review.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByLabel('Message')).toBeVisible();
  await expect(page.getByLabel('Message')).not.toBeFocused();

  // Pick the node, collapse it, and open the same chat from the inbox: the node opens again to show it.
  await launch.getByRole('button', { name: 'Launch', exact: true }).click();
  await launch.getByRole('button', { name: 'Collapse' }).click();
  await expect(launch).toHaveAttribute('aria-expanded', 'false');
  await review.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(launch).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('treeitem', { level: 2, selected: true }).filter({ hasText: 'Chat' })).toBeVisible();
});
