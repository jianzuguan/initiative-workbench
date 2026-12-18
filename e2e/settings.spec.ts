// Settings: the folder new terminals start in. Home by default; a missing folder is refused.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { expect, shots, test } from './fixtures.ts';

/** Opens a new terminal, prints its folder, and expects `folder`. */
async function newTerminalPrints(page: import('@playwright/test').Page, folder: string) {
  await page.getByRole('button', { name: 'New terminal' }).click();
  const screen = page.getByTestId('terminal-screen');
  await expect(screen).toBeVisible();
  await screen.click();
  await page.keyboard.type('echo "at:$PWD:"');
  await page.keyboard.press('Enter');
  await expect(screen.getByText(`at:${folder}:`, { exact: false }).last()).toBeVisible();
}

test('a new terminal starts in your home folder by default', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByLabel('Terminal start folder')).toHaveValue('');
  await expect(page.getByText(`Leave it empty for your home folder (${homedir()})`)).toBeVisible();
  await page.keyboard.press('Escape');
  await newTerminalPrints(page, homedir());
});

test.describe('choosing a folder', () => {
  // Saving a folder that isn't there is refused, and the browser logs that 400.
  test.use({ expectedConsoleErrors: [/status of 400/] });

  test('refuses a missing folder, saves a real one, and goes back to home', async ({ page, server }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Settings' }).click();
    const field = page.getByLabel('Terminal start folder');
    await field.fill(join(server.home, 'nope'));
    await field.press('Enter');
    await expect(page.getByRole('alert')).toContainText(`There is no folder at ${join(server.home, 'nope')}`);

    await field.fill(server.repoDir);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Use home folder' })).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
    await page.getByRole('dialog').screenshot({ path: join(shots, 'settings.png') });
    await page.keyboard.press('Escape');
    await newTerminalPrints(page, server.repoDir);
    await page.screenshot({ path: join(shots, 'settings-terminal.png') });

    // Kept on the server: still there after a reload.
    await page.reload();
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(field).toHaveValue(server.repoDir);
    await page.getByRole('button', { name: 'Use home folder' }).click();
    await expect(field).toHaveValue('');
    await page.keyboard.press('Escape');
    await newTerminalPrints(page, homedir());
  });
});
