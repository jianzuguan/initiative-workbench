// Terminals and chats as nodes: anything nests under them, by button or by dragging, and a node can be turned into a
// terminal (and back) without losing its name, place or children.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, shots, test } from './fixtures.ts';

const row = (page: Page, name: string | RegExp) =>
  page.getByRole('treeitem').filter({ has: page.getByText(name, { exact: true }) });

async function nameNewNode(page: Page, name: string) {
  await page.getByLabel('Name for New node').fill(name);
  await page.getByLabel('Name for New node').press('Enter');
  await expect(row(page, name)).toBeVisible();
}

async function newTopNode(page: Page, name: string) {
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await nameNewNode(page, name);
}

async function pick(page: Page, name: string, action: string) {
  await row(page, name).hover();
  await page.getByRole('button', { name: `More actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: action }).click();
}

test('nodes nest under a terminal and a chat, with the button or by dragging onto an empty one', async ({ page }) => {
  await page.goto('/');
  await newTopNode(page, 'Release notes');
  await newTopNode(page, 'Bug list');
  await page.getByRole('button', { name: 'New terminal', exact: true }).click();
  const terminal = row(page, /^Terminal /);
  await expect(terminal).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'New chat', exact: true }).click();
  const chat = row(page, /^Chat /);
  await expect(chat).toHaveAttribute('aria-selected', 'true');

  // Both are still empty: dropping a node on them puts it inside.
  await row(page, 'Release notes').dragTo(terminal);
  await expect(row(page, 'Release notes')).toHaveAttribute('aria-level', '3');
  await expect(terminal).toHaveAttribute('aria-expanded', 'true');
  await row(page, 'Bug list').dragTo(chat);
  await expect(row(page, 'Bug list')).toHaveAttribute('aria-level', '3');
  await expect(chat).toHaveAttribute('aria-expanded', 'true');

  await terminal.hover();
  await terminal.getByRole('button', { name: /^New node in Terminal / }).click();
  await nameNewNode(page, 'Under the terminal');
  await expect(row(page, 'Under the terminal')).toHaveAttribute('aria-level', '3');
  await chat.hover();
  await chat.getByRole('button', { name: /^New node in Chat / }).click();
  await nameNewNode(page, 'Under the chat');
  await expect(row(page, 'Under the chat')).toHaveAttribute('aria-level', '3');
  await terminal.hover();
  await page.getByTestId('panel-tree').screenshot({ path: join(shots, 'nesting.png') });
});

test('a node with children turns into a terminal in place, and back', async ({ page }) => {
  await page.goto('/');
  await newTopNode(page, 'Website');
  await newTopNode(page, 'Later');
  await row(page, 'Website').hover();
  await page.getByRole('button', { name: 'New node in Website' }).click();
  await nameNewNode(page, 'Landing page');
  await row(page, 'Website').hover();
  await page.getByRole('button', { name: 'More actions for Website' }).click();
  await expect(page.getByRole('menuitem', { name: 'Turn into terminal' })).toBeVisible();
  await page.screenshot({ path: join(shots, 'turn-into-terminal-menu.png') });
  await page.getByRole('menuitem', { name: 'Turn into terminal' }).click();

  // The same row, now open as a shell, with its child still under it and the next node still after it.
  const website = row(page, 'Website');
  await expect(website).toHaveAttribute('aria-selected', 'true');
  await expect(website).toHaveAttribute('aria-level', '1');
  await expect(row(page, 'Landing page')).toHaveAttribute('aria-level', '2');
  await expect(page.getByRole('treeitem')).toHaveText([/Website/, /Landing page/, /Later/]);
  await website.getByTestId('tree-row-icon').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Terminal');
  const screen = page.getByTestId('terminal-screen');
  await screen.click();
  await page.keyboard.type('echo made from a node', { delay: 30 });
  await page.keyboard.press('Enter');
  await expect(screen.getByText('made from a node', { exact: false }).last()).toBeVisible();

  // It still takes nodes, and is renamed like one: its terminal's title follows.
  await website.hover();
  await page.getByRole('button', { name: 'New node in Website' }).click();
  await nameNewNode(page, 'Pricing page');
  await expect(row(page, 'Pricing page')).toHaveAttribute('aria-level', '2');
  await pick(page, 'Website', 'Rename');
  await page.getByLabel('Name for Website').fill('Site shell');
  await page.getByLabel('Name for Website').press('Enter');
  await expect(page.getByTestId('panel-terminal').getByText('Site shell')).toBeVisible();
  await page.screenshot({ path: join(shots, 'node-as-terminal.png') });

  await pick(page, 'Site shell', 'Turn back into a node');
  await expect(row(page, 'Site shell')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByRole('treeitem')).toHaveText([/Site shell/, /Landing page/, /Pricing page/, /Later/]);
});
