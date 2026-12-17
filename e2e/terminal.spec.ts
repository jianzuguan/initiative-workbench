// A terminal node runs a real shell in its folder.
import { join } from 'node:path';
import { expect, shots, test } from './fixtures.ts';

test('a terminal runs a command and shows its answer', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New terminal' }).click();
  const screen = page.getByTestId('terminal-screen');
  await expect(page.getByRole('treeitem', { selected: true }).filter({ hasText: 'Terminal' })).toBeVisible();
  await screen.click();
  await page.keyboard.type('echo e2e-$((40+2))');
  await page.keyboard.press('Enter');
  await expect(screen.getByText('e2e-42', { exact: false }).last()).toBeVisible();
  await page.screenshot({ path: join(shots, 'terminal.png') });
});
