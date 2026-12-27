// The theme: light, dark or the computer's own mode, and themes with your own colours.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createSession, expect, shots, test } from './fixtures.ts';

const openSettings = (page: Page) => page.getByRole('button', { name: 'Settings' }).click();
const mode = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name });
const DARK = 'oklch(0.145 0 0)';
const LIGHT = 'oklch(1 0 0)';

/** Waits until the page's background is this colour. */
async function expectBackground(page: Page, color: string) {
  await expect(page.getByTestId('theme-root')).toHaveCSS('background-color', color);
}

test('switches between dark, light and the mode of the computer', async ({ page, server }) => {
  await createSession(server.url, 'Look around');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  // A finished turn puts an answer, a review card and status colours on screen.
  await page.getByRole('treeitem').filter({ hasText: 'Look around' }).click();
  await page.getByLabel('Message').fill('What is in this folder?');
  await page.getByLabel('Message').press('Control+Enter');
  await expect(page.getByTestId('final-answer')).toBeVisible();
  // Dark until chosen otherwise, whatever the computer uses.
  await expectBackground(page, DARK);

  await openSettings(page);
  await expect(mode(page, 'Dark')).toBeChecked();
  await mode(page, 'Light').click();
  await expectBackground(page, LIGHT);
  await page.screenshot({ path: join(shots, 'theme-settings.png') });
  await page.keyboard.press('Escape');
  await page.screenshot({ path: join(shots, 'theme-light.png') });

  await openSettings(page);
  await mode(page, 'Dark').click();
  await expectBackground(page, DARK);
  await mode(page, 'System').click();
  await expectBackground(page, LIGHT);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expectBackground(page, DARK);
  await page.emulateMedia({ colorScheme: 'light' });
  await expectBackground(page, LIGHT);
});

test('starts in the saved theme before the server has answered', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await mode(page, 'Light').click();
  await expectBackground(page, LIGHT);
  // The server never answers, so only what this browser remembered can paint the page.
  await page.route('**/api/**', () => {});
  await page.reload();
  await expectBackground(page, LIGHT);
});

test('makes, changes and removes a theme with your own colours', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await page.getByRole('button', { name: 'New theme' }).click();
  await page.getByLabel('Theme name').fill('Midnight');
  await page.getByLabel('Background', { exact: true }).fill('#1b1430');
  await page.getByLabel('Text', { exact: true }).fill('#e8e0ff');
  // The app shows the colours while they are being picked.
  await expectBackground(page, 'rgb(27, 20, 48)');
  await page.getByLabel('Pick main buttons').fill('#ff7ad9');
  await expect(page.getByLabel('Main buttons', { exact: true })).toHaveValue('#ff7ad9');
  await page.screenshot({ path: join(shots, 'theme-editor.png') });

  // Text nobody could read can't be saved, and isn't previewed.
  await page.getByLabel('Text', { exact: true }).fill('#221a38');
  await expect(page.getByText('Text on the background is too faint')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save theme' })).toBeDisabled();
  await page.getByLabel('Text', { exact: true }).fill('#e8e0ff');
  await page.getByRole('button', { name: 'Save theme' }).click();

  await expect(page.getByLabel('Dark theme')).toHaveValue(/^custom:/);
  await expect(page.getByTestId('theme-row')).toContainText('Midnight');
  await expectBackground(page, 'rgb(27, 20, 48)');
  await page.keyboard.press('Escape');
  await page.screenshot({ path: join(shots, 'theme-custom.png') });
  await page.reload();
  await expectBackground(page, 'rgb(27, 20, 48)');

  await openSettings(page);
  // Cancelling a change puts the saved colours back.
  await page.getByRole('button', { name: 'Edit Midnight' }).click();
  await page.getByLabel('Background', { exact: true }).fill('#002030');
  await expectBackground(page, 'rgb(0, 32, 48)');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expectBackground(page, 'rgb(27, 20, 48)');
  await page.getByRole('button', { name: 'Edit Midnight' }).click();
  await page.getByLabel('Background', { exact: true }).fill('#002030');
  await page.getByRole('button', { name: 'Save theme' }).click();
  await expectBackground(page, 'rgb(0, 32, 48)');

  await page.getByLabel('Dark theme').selectOption('Workbench');
  await expectBackground(page, DARK);
  await page.getByLabel('Dark theme').selectOption('Midnight');
  await expectBackground(page, 'rgb(0, 32, 48)');
  await page.getByRole('button', { name: 'Remove Midnight' }).click();
  await expect(page.getByTestId('theme-row')).toBeHidden();
  await expectBackground(page, DARK);
});

test('takes a theme file made for Orca', async ({ page }) => {
  await page.goto('/');
  await openSettings(page);
  await mode(page, 'Light').click();
  await page.getByRole('button', { name: 'Paste theme file' }).click();
  const file = page.getByLabel('Theme file');
  await file.fill('{ "base": "light" }');
  await expect(page.getByText('A theme needs a background and a text colour')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  await file.fill(
    JSON.stringify({
      schemaVersion: 1,
      base: 'light',
      tokens: { '--background': '#fdf6e3', '--foreground': '#3b3b3b', '--sidebar': '#eee8d5', '--primary': '#005fb8' },
    }),
  );
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Theme name').fill('Paper');
  await page.getByRole('button', { name: 'Save theme' }).click();
  await expect(page.getByLabel('Light theme')).toHaveValue(/^custom:/);
  await expectBackground(page, 'rgb(253, 246, 227)');
});

test('an open terminal changes with the theme', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New terminal' }).click();
  const screen = page.getByTestId('terminal-screen');
  await expect(screen).toBeVisible();
  await openSettings(page);
  await mode(page, 'Light').click();
  await expectBackground(page, LIGHT);
  await page.keyboard.press('Escape');
  await screen.click();
  await page.keyboard.type("printf 'plain %s \\033[33myellow %s\\033[0m\\n' $((40+2)) $((40+3))");
  await page.keyboard.press('Enter');
  // Near-black text, and a yellow darkened from the usual rgb(196, 160, 0) so it reads on white.
  await expect(screen.getByText('plain 42')).toHaveCSS('color', DARK);
  await expect(screen.getByText('yellow 43')).toBeVisible();
  await expect(screen.getByText('yellow 43')).not.toHaveCSS('color', 'rgb(196, 160, 0)');
  await page.screenshot({ path: join(shots, 'theme-terminal.png') });
});
