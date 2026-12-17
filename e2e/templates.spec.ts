// Prompt templates: a click inserts the text after what is typed, nothing is sent, and new ones can be added.
import { join } from 'node:path';
import { createSession, expect, shots, test } from './fixtures.ts';

test('a template inserts its text; one added in the editor shows straight away', async ({ page, server }) => {
  await createSession(server.url, 'chat');
  await page.goto('/');
  await page
    .getByRole('treeitem')
    .filter({ has: page.getByText('chat', { exact: true }) })
    .click();
  const message = page.getByLabel('Message');
  const composer = page.getByTestId('panel-composer');
  await message.fill('First this.');
  await composer.getByRole('button', { name: 'Wrap up' }).click();
  await expect(message).toHaveValue(/^First this\.\nWrap up: make sure everything is committed/);
  await expect(message).toBeFocused();
  await composer.getByRole('button', { name: 'Edit templates' }).click();
  const templates = page.getByRole('dialog', { name: 'Prompt templates' });
  await templates.getByLabel('Template label').fill('Plan');
  await templates.getByLabel('Template text').fill('Write a short plan before changing any code.');
  await templates.getByRole('button', { name: 'Add template' }).click();
  await expect(templates.getByTestId('template').filter({ hasText: 'Plan' })).toBeVisible();
  await templates.screenshot({ path: join(shots, 'templates.png') });
  await page.keyboard.press('Escape');
  await expect(templates).toHaveCount(0);
  await message.fill('');
  await composer.getByRole('button', { name: 'Plan', exact: true }).click();
  await expect(message).toHaveValue('Write a short plan before changing any code.');
});
