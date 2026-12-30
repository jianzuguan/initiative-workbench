// The tree: nodes nested in nodes, each holding a chat, a terminal or nothing yet, drag and drop, repos, git branches on a node, and worktrees.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { APIResponse, Page } from '@playwright/test';
import { createSession, expect, shots, test } from './fixtures.ts';

const row = (page: Page, name: string | RegExp) =>
  page.getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) });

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

test('the title bar starts a node, a chat or a terminal', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByTestId('panel-tree');
  // Three buttons and nothing else (the tree is empty, so no row buttons yet).
  await expect(panel.getByRole('button')).toHaveCount(3);

  await panel.getByRole('button', { name: 'New chat', exact: true }).click();
  await panel.getByRole('button', { name: 'New terminal', exact: true }).click();
  await expect(page.getByRole('treeitem', { level: 1 }).filter({ hasText: 'Chat' })).toBeVisible();
  await expect(page.getByRole('treeitem', { level: 1, selected: true }).filter({ hasText: 'Terminal' })).toBeVisible();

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

test('anything nests under anything, by button or by dragging onto it, empty or not', async ({ page, server }) => {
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

  // Drag the API-made chat from the top level into the node.
  const loose = row(page, 'loose');
  await loose.dragTo(work);
  await expect(loose).toHaveAttribute('aria-level', '2');

  await loose.hover();
  await page.getByRole('button', { name: 'New node in loose' }).click();
  await page.getByLabel('Name for New node').fill('Under the chat');
  await page.getByLabel('Name for New node').press('Enter');
  await expect(row(page, 'Under the chat')).toHaveAttribute('aria-level', '3');

  // A terminal with nothing under it takes a node dropped on it too.
  const terminal = row(page, /^Terminal /);
  await expect(terminal.getByRole('button', { name: /Collapse|Expand/ })).toHaveCount(0);
  await row(page, 'Under the chat').dragTo(terminal);
  await expect(terminal).toHaveAttribute('aria-expanded', 'true');
  await expect(loose.getByRole('button', { name: /Collapse|Expand/ })).toHaveCount(0);
  await page.getByTestId('panel-tree').screenshot({ path: join(shots, 'nesting.png') });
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

  // Give it a child, then start a chat: it opens in Launch itself, which keeps its name and child, and the keyboard
  // lands in the prompt box.
  await launch.hover();
  await page.getByRole('button', { name: 'New node in Launch' }).click();
  await page.getByLabel('Name for New node').fill('Press kit');
  await page.getByLabel('Name for New node').press('Enter');
  await expect(row(page, 'Press kit')).toHaveAttribute('aria-level', '2');
  await choices.getByRole('button', { name: /Start a chat/ }).click();
  await expect(page.getByTestId('panel-conversation')).toBeVisible();
  await expect(page.getByLabel('Message')).toBeFocused();
  await expect(launch).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('treeitem')).toHaveText([/Launch/, /Press kit/]);

  // The child holds a terminal in the same way.
  const kit = row(page, 'Press kit');
  await kit.getByRole('button', { name: 'Press kit', exact: true }).click();
  await page.getByRole('button', { name: /Start a terminal/ }).click();
  await expect(page.getByTestId('panel-terminal').getByRole('heading', { name: 'Press kit' })).toBeVisible();
  await kit.getByTestId('tree-row-icon').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Terminal');
  await page.screenshot({ path: join(shots, 'node-as-terminal.png') });

  // An unsent prompt survives picking an empty node and coming back to the chat.
  await launch.getByRole('button', { name: 'Launch', exact: true }).click();
  await page.getByLabel('Message').fill('half-written prompt');
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').fill('Empty');
  await page.getByLabel('Name for New node').press('Enter');
  await row(page, 'Empty').getByRole('button', { name: 'Empty', exact: true }).click();
  await expect(page.getByTestId('panel-node')).toBeVisible();
  await launch.getByRole('button', { name: 'Launch', exact: true }).click();
  await expect(page.getByLabel('Message')).toHaveValue('half-written prompt');

  // Send it, so the finished turn waits in the inbox. Opening the chat from there doesn't pull the keyboard into the
  // prompt box again: only a chat just started does that.
  await page.getByRole('button', { name: 'Send' }).click();
  const review = page.getByTestId('panel-inbox').getByTestId('inbox-review');
  await expect(review).toHaveCount(1);
  await kit.getByRole('button', { name: 'Press kit', exact: true }).click();
  await expect(page.getByTestId('panel-terminal')).toBeVisible();
  await review.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByLabel('Message')).toBeVisible();
  await expect(page.getByLabel('Message')).not.toBeFocused();

  // Collapse a node over the chat and open the chat from the inbox: the node opens again to show it.
  await launch.dragTo(row(page, 'Empty'));
  await expect(launch).toHaveAttribute('aria-level', '2');
  const empty = row(page, 'Empty');
  await empty.getByRole('button', { name: 'Empty', exact: true }).click();
  await empty.getByRole('button', { name: 'Collapse' }).click();
  await expect(launch).toHaveCount(0);
  await review.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(launch).toHaveAttribute('aria-selected', 'true');
});

test('archiving a node asks first when others sit under it, and takes them along', async ({ page }) => {
  await page.goto('/');
  for (const name of ['Old plan', 'Lone']) {
    await page.getByRole('button', { name: 'New node', exact: true }).click();
    await page.getByLabel('Name for New node').fill(name);
    await page.getByLabel('Name for New node').press('Enter');
    await expect(row(page, name)).toBeVisible();
  }
  const archive = async (name: string) => {
    await row(page, name).hover();
    await page.getByRole('button', { name: `More actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
  };
  await row(page, 'Old plan').hover();
  await page.getByRole('button', { name: 'New chat in Old plan' }).click();
  await expect(page.getByRole('treeitem', { level: 2 })).toHaveCount(1);

  await archive('Old plan');
  const dialog = page.getByRole('dialog', { name: 'Archive Old plan?' });
  await expect(dialog.getByText('Everything under it is archived too', { exact: false })).toBeVisible();
  await page.screenshot({ path: join(shots, 'archive-node.png') });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('treeitem')).toHaveCount(3);
  await archive('Old plan');
  await dialog.getByRole('button', { name: 'Archive all' }).click();
  await expect(page.getByRole('treeitem')).toHaveText([/Lone/]);

  // Nothing under it: archived at once.
  await archive('Lone');
  await expect(page.getByRole('treeitem')).toHaveCount(0);
});

test('each indent level has its own rainbow colour, repeating after six', async ({ page, request }) => {
  let parentId: string | undefined;
  for (let level = 1; level <= 8; level++) {
    const response: APIResponse = await request.post('/api/nodes', { data: { name: `Level ${level}`, parentId } });
    expect(response.ok()).toBe(true);
    parentId = ((await response.json()) as { id: string }).id;
  }
  // "System" follows the emulated computer, so one setting covers both modes.
  const settings = await request.patch('/api/settings', { data: { themeMode: 'system' } });
  expect(settings.ok()).toBe(true);
  await page.goto('/');

  // No columns at the top level, then one more for each level down.
  await expect(row(page, 'Level 1').getByTestId('indent-guide')).toHaveCount(0);
  await expect(row(page, 'Level 3').getByTestId('indent-guide')).toHaveCount(2);
  const guides = row(page, 'Level 8').getByTestId('indent-guide');
  await expect(guides).toHaveCount(7);

  const coloursIn = async (colorScheme: 'light' | 'dark', background: string) => {
    await page.emulateMedia({ colorScheme });
    await expect(page.getByTestId('theme-root')).toHaveCSS('background-color', background);
    return guides.evaluateAll((all) => all.map((guide) => getComputedStyle(guide).borderLeftColor));
  };
  const light = await coloursIn('light', 'oklch(1 0 0)');
  await page.screenshot({ path: `${shots}/rainbow-indentation-light.png` });
  const colours = await coloursIn('dark', 'oklch(0.145 0 0)');
  for (const seven of [light, colours]) {
    expect(new Set(seven.slice(0, 6)).size).toBe(6);
    expect(seven[6]).toBe(seven[0]);
  }

  // A level is the same colour on every row, and in the name field of a new node.
  await expect(row(page, 'Level 3').getByTestId('indent-guide').first()).toHaveCSS(
    'border-left-color',
    colours[0] ?? '',
  );
  await row(page, 'Level 3').hover();
  await page.getByRole('button', { name: 'New node in Level 3', exact: true }).click();
  const field = page.getByRole('treeitem').filter({ has: page.getByLabel('Name for New node') });
  await expect(field.getByTestId('indent-guide')).toHaveCount(3);
  await page.screenshot({ path: `${shots}/rainbow-indentation.png` });
});
