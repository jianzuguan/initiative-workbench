// Ideas: captured from anywhere with "n", reviewed in the same dialog, typed or spoken, plus the vocabulary.
import { join } from 'node:path';
import { expect, shots, test } from './fixtures.ts';

test('an idea is typed, saved with Ctrl+Enter, and picked up', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Connected')).toBeVisible();
  await page.keyboard.press('n');
  const ideaBox = page.getByLabel('New idea');
  await ideaBox.fill('Try a dark theme for the inbox');
  await ideaBox.press('Control+Enter');
  const dialog = page.getByRole('dialog', { name: 'Ideas' });
  await expect(dialog.getByTestId('idea').filter({ hasText: 'Try a dark theme for the inbox' })).toBeVisible();
  await expect(ideaBox).toHaveValue('');
  await ideaBox.fill('Group ideas by initiative');
  await dialog.getByRole('button', { name: 'Save idea' }).click();
  await dialog.getByRole('button', { name: 'Pick up: Try a dark theme for the inbox' }).click();
  await dialog.getByRole('button', { name: 'Show reviewed (1)' }).click();
  await expect(dialog.getByText('picked up')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Ideas (1)' })).toBeVisible();
});

test('voice: record, pick a version, and it only fills the box until saved', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Ideas/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Ideas' });
  const ideaBox = page.getByLabel('New idea');
  await dialog.getByRole('button', { name: 'Record voice' }).click();
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  const transcript = dialog.getByTestId('transcript');
  await expect(transcript.getByText('So the idea is to add a dark theme for the inbox.')).toBeVisible();
  await expect(transcript.getByText('um so the idea is to add a dark theme uh for the inbox')).toBeVisible();
  // Claude's version only on request; it is picked once it arrives, and you can still go back.
  await transcript.getByRole('button', { name: 'Polish with Claude' }).click();
  await expect(
    transcript
      .getByRole('button', { name: /^Polished by Claude/, pressed: true })
      .getByText('Polished: So the idea is to add a dark theme for the inbox.'),
  ).toBeVisible();
  await expect(transcript.getByRole('button', { name: 'Polish with Claude' })).toHaveCount(0);
  await dialog.screenshot({ path: join(shots, 'voice.png') });
  await transcript.getByRole('button', { name: /^Tidied/ }).click();
  await transcript.getByRole('button', { name: 'Use this' }).click();
  await expect(ideaBox).toHaveValue('So the idea is to add a dark theme for the inbox.');
  await dialog.getByRole('button', { name: 'Save idea' }).click();
  await expect(
    dialog
      .getByTestId('idea')
      .filter({ hasText: 'So the idea is to add a dark theme for the inbox.' })
      .getByText('spoken', { exact: false }),
  ).toBeVisible();
  await dialog.screenshot({ path: join(shots, 'ideas.png') });
});

test('vocabulary: words voice input should spell your way', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Vocabulary' }).click();
  const vocabulary = page.getByRole('dialog', { name: 'Vocabulary' });
  await vocabulary.getByLabel('New word').fill('TanStack');
  await vocabulary.getByLabel('New word').press('Enter');
  await expect(vocabulary.getByRole('button', { name: 'Remove TanStack' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(vocabulary).toHaveCount(0);
});
