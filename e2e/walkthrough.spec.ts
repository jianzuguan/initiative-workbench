// The main flows end to end, recorded as one video for UI pull requests: add a node, add a nested
// node, add a terminal, then start a chat and send from the prompt box.
import { join } from 'node:path';
import { expect, shots, test } from './fixtures.ts';

test('add a node, a nested node and a terminal, then chat', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Connected')).toBeVisible();

  // A node: it appears at once as "New node", named in place.
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').pressSequentially('Website redesign', { delay: 30 });
  await page.getByLabel('Name for New node').press('Enter');
  const website = page.getByRole('treeitem').filter({ hasText: 'Website redesign' });
  await expect(website).toHaveAttribute('aria-level', '1');

  // Nested nodes: a node in that node, and a node in that one.
  await website.hover();
  await page.getByRole('button', { name: 'New node in Website redesign' }).click();
  await page.getByLabel('Name for New node').pressSequentially('Landing page', { delay: 30 });
  await page.getByLabel('Name for New node').press('Enter');
  const landing = page.getByRole('treeitem').filter({ hasText: 'Landing page' });
  await expect(landing).toHaveAttribute('aria-level', '2');
  await landing.hover();
  await page.getByRole('button', { name: 'New node in Landing page' }).click();
  await page.getByLabel('Name for New node').pressSequentially('Hero section', { delay: 30 });
  await page.getByLabel('Name for New node').press('Enter');
  const hero = page.getByRole('treeitem').filter({ hasText: 'Hero section' });
  await expect(hero).toHaveAttribute('aria-level', '3');

  // A terminal in the top node, from its "…" menu: a real shell.
  await website.hover();
  await page.getByRole('button', { name: 'More actions for Website redesign' }).click();
  await page.getByRole('menuitem', { name: 'New terminal' }).click();
  const screen = page.getByTestId('terminal-screen');
  await expect(page.getByRole('treeitem', { selected: true }).filter({ hasText: 'Terminal' })).toBeVisible();
  await screen.click();
  await page.keyboard.type('echo hello from the terminal', { delay: 30 });
  await page.keyboard.press('Enter');
  await expect(screen.getByText('hello from the terminal', { exact: false }).last()).toBeVisible();

  // A chat in the nested node, sent from the prompt box.
  await hero.hover();
  await page.getByRole('button', { name: 'New chat in Hero section' }).click();
  await expect(page.getByRole('treeitem', { selected: true })).toHaveAttribute('aria-level', '4');
  const message = page.getByLabel('Message');
  await message.pressSequentially('Sketch three layouts for the hero section', { delay: 20 });
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByTestId('final-answer').getByText('You said: Sketch three layouts')).toBeVisible();
  await page.screenshot({ path: join(shots, 'walkthrough.png') });
});
