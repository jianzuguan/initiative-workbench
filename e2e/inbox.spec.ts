// The inbox: permission requests wait there until answered, finished turns wait for review,
// keys work the queue, and "Research" runs a side session whose answer goes back on a click.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createSession, expect, shots, test } from './fixtures.ts';

async function openSession(page: Page, title: string) {
  await page.goto('/');
  await page
    .getByRole('treeitem')
    .filter({ has: page.getByText(title, { exact: true }) })
    .click();
}

async function send(page: Page, text: string) {
  await page.getByLabel('Message').fill(text);
  await page.getByLabel('Message').press('Control+Enter');
}

test('a permission request waits in the inbox until allowed; a review is marked done', async ({ page, server }) => {
  await createSession(server.url, 'asker');
  await openSession(page, 'asker');
  const inbox = page.getByTestId('panel-inbox');
  await send(page, 'go [ask]');
  const request = inbox.getByTestId('inbox-permission');
  await expect(request).toBeVisible();
  await page.screenshot({ path: join(shots, 'inbox-permission.png') });
  await request.getByRole('button', { name: 'Allow', exact: true }).click();
  await expect(request).toHaveCount(0);
  await expect(page.getByTestId('final-answer').getByText('You said: go [ask]')).toBeVisible();
  const review = inbox.getByTestId('inbox-review');
  await expect(review).toHaveCount(1);
  await review.getByRole('button', { name: 'Done' }).click();
  await expect(review).toHaveCount(0);
});

test('from the keyboard: i jumps to the inbox, y allows, e marks the review done', async ({ page, server }) => {
  await createSession(server.url, 'asker');
  await openSession(page, 'asker');
  const inbox = page.getByTestId('panel-inbox');
  await send(page, 'again [ask]');
  const request = inbox.getByTestId('inbox-permission');
  await expect(request).toBeVisible();
  await page.getByLabel('Message').blur();
  await page.keyboard.press('i');
  await expect(request).toBeFocused();
  await inbox.screenshot({ path: join(shots, 'inbox-keys.png') });
  await page.keyboard.press('y');
  await expect(request).toHaveCount(0);
  await expect(page.getByTestId('final-answer').getByText('You said: again [ask]')).toBeVisible();
  const review = inbox.getByTestId('inbox-review');
  await expect(review).toHaveCount(1);
  await page.keyboard.press('i');
  await page.keyboard.press('e');
  await expect(review).toHaveCount(0);
});

test('Research runs a side session; only a click sends its answer back', async ({ page, server }) => {
  await createSession(server.url, 'asker');
  await openSession(page, 'asker');
  const inbox = page.getByTestId('panel-inbox');
  await send(page, 'plain');
  await expect(page.getByTestId('final-answer').getByText('You said: plain')).toBeVisible();
  const reviews = inbox.getByTestId('inbox-review');
  const mine = reviews.filter({ hasText: 'asker' });
  await mine.getByRole('button', { name: 'Research: Finished, ready for review' }).click();
  const note = mine.getByTestId('research');
  await expect(note.getByText('You said:', { exact: false }).first()).toBeVisible({ timeout: 15_000 });
  await inbox.screenshot({ path: join(shots, 'inbox-research.png') });
  // The research session reports on the card only: it raises no review of its own.
  await expect(reviews.filter({ hasText: 'Research:' })).toHaveCount(0);
  await expect(
    page.getByRole('treeitem').filter({ hasText: 'Research: Finished' }).getByText('research', { exact: true }),
  ).toBeVisible();
  await mine.getByRole('button', { name: 'Send to session' }).click();
  await expect(
    page.getByTestId('final-answer').getByText('You said: Here is what a side session found out:', { exact: false }),
  ).toBeVisible();
});

test('a click anywhere on a card opens its session; its buttons keep their own click', async ({ page, server }) => {
  const sessions: [string, string][] = [
    ['Fix login redirect', 'look at the login redirect'],
    ['Write release notes', 'draft the release notes'],
  ];
  for (const [title, text] of sessions) {
    const id = await createSession(server.url, title);
    await page.request.post(`${server.url}/api/sessions/${id}/messages`, { data: { text } });
  }
  await openSession(page, 'Fix login redirect');
  const inbox = page.getByTestId('panel-inbox');
  const selected = page.getByRole('treeitem', { selected: true });
  await expect(selected).toContainText('Fix login redirect');
  const other = inbox.getByTestId('inbox-review').filter({ hasText: 'Write release notes' });
  await other.getByText('Finished, ready for review', { exact: true }).click();
  await expect(selected).toContainText('Write release notes');
  await expect(page.getByText('You said: draft the release notes')).toBeVisible();
  await page.screenshot({ path: join(shots, 'inbox-card-click.png') });
  // A button on the card does its own thing only: snoozing doesn't open the session.
  const first = inbox.getByTestId('inbox-review').filter({ hasText: 'Fix login redirect' });
  await first.getByRole('button', { name: 'Snooze for an hour: Finished, ready for review' }).click();
  await expect(first.getByText('until', { exact: false })).toBeVisible();
  await expect(selected).toContainText('Write release notes');
});
