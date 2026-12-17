// The prompt box (drawn like Orca's composer): one round button that sends, or stops a running turn.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createSession, expect, shots, test } from './fixtures.ts';

async function openChat(page: Page) {
  await page.goto('/');
  await page
    .getByRole('treeitem')
    .filter({ has: page.getByText('chat', { exact: true }) })
    .click();
}

test('with no session selected, the box and its Send button are disabled', async ({ page }) => {
  await page.goto('/');
  const composer = page.getByTestId('panel-composer');
  await expect(composer.getByLabel('Message')).toBeDisabled();
  await expect(composer.getByLabel('Message')).toHaveAttribute('placeholder', 'Select a session first');
  await expect(composer.getByRole('button', { name: 'Send' })).toBeDisabled();
  await expect(composer.getByRole('button', { name: 'Edit templates' })).toHaveCount(0);
});

test('Send is enabled only once there is text, and clicking it sends and empties the box', async ({ page, server }) => {
  await createSession(server.url, 'chat');
  await openChat(page);
  const composer = page.getByTestId('panel-composer');
  const message = composer.getByLabel('Message');
  const send = composer.getByRole('button', { name: 'Send' });
  await expect(send).toBeDisabled();
  await message.fill('   ');
  await expect(send).toBeDisabled();
  await message.fill('from the round button');
  await expect(send).toBeEnabled();
  await composer.screenshot({ path: join(shots, 'prompt-box.png') });
  await send.click();
  await expect(message).toHaveValue('');
  await expect(page.getByTestId('final-answer').getByText('You said: from the round button')).toBeVisible();
});

test('while a turn runs, the button is Stop when the box is empty and Send once you type', async ({ page, server }) => {
  await createSession(server.url, 'chat');
  await openChat(page);
  const composer = page.getByTestId('panel-composer');
  const message = composer.getByLabel('Message');
  await message.fill('stop me');
  await message.press('Control+Enter');
  const stop = composer.getByRole('button', { name: 'Stop' });
  await expect(stop).toBeVisible();
  await expect(composer.getByRole('button', { name: 'Send' })).toHaveCount(0);
  await composer.screenshot({ path: join(shots, 'prompt-box-running.png') });
  // Typing a follow-up turns the button back into Send; emptying the box brings Stop back.
  await message.fill('next');
  await expect(composer.getByRole('button', { name: 'Send' })).toBeEnabled();
  await expect(stop).toHaveCount(0);
  await message.fill('');
  await stop.click();
  await expect(page.getByText('Turn stopped before it finished.')).toBeVisible();
  await expect(stop).toHaveCount(0);
  await expect(composer.getByRole('button', { name: 'Send' })).toBeDisabled();
});
