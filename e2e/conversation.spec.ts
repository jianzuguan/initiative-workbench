// A conversation: a turn typed live, the folded working-out, stopping a turn, and branching a session.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createSession, expect, shots, test } from './fixtures.ts';

async function openSession(page: Page, title: string) {
  await page.goto('/');
  await page
    .getByRole('treeitem')
    .filter({ has: page.getByText(title, { exact: true }) })
    .click();
  await expect(page.getByRole('treeitem', { selected: true }).getByText(title, { exact: true })).toBeVisible();
}

async function send(page: Page, text: string) {
  await page.getByLabel('Message').fill(text);
  await page.getByLabel('Message').press('Control+Enter');
}

test('a turn is typed live, then the answer replaces the draft; the working-out is folded', async ({
  page,
  server,
}) => {
  await createSession(server.url, 'chat');
  await openSession(page, 'chat');
  await send(page, 'from the browser');
  const draft = page.getByTestId('live-draft');
  await expect(draft.getByText('You said:')).toBeVisible();
  const answer = page.getByTestId('final-answer');
  await expect(answer.getByText('You said: from the browser')).toBeVisible();
  await expect(draft, 'the draft should be gone once the answer arrives').toHaveCount(0);
  // The working-out (the Echo tool call) is folded until clicked.
  const working = page.getByTestId('working-out');
  const tool = working.getByText('Echo', { exact: true });
  await expect(tool).toBeHidden();
  await working.getByRole('button', { expanded: false }).click();
  await expect(tool).toBeVisible();
  await expect(working.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
});

test('Stop ends a running turn', async ({ page, server }) => {
  await createSession(server.url, 'chat');
  await openSession(page, 'chat');
  await send(page, 'stop me');
  // The button shows only while a turn runs, and the turn ends as stopped.
  const stop = page.getByRole('button', { name: 'Stop' });
  await stop.click();
  await expect(page.getByText('Turn stopped before it finished.')).toBeVisible();
  await expect(stop).toHaveCount(0);
});

test('a branch opens under its session with the conversation so far, and can be archived', async ({ page, server }) => {
  await createSession(server.url, 'chat');
  await openSession(page, 'chat');
  await send(page, 'hello');
  await expect(page.getByTestId('final-answer').getByText('You said: hello')).toBeVisible();
  const parent = page.getByRole('treeitem').filter({ has: page.getByText('chat', { exact: true }) });
  await parent.hover();
  await page.getByRole('button', { name: 'Branch chat' }).click();
  const branch = page.getByRole('treeitem').filter({ hasText: 'chat (branch)' });
  await expect(branch).toHaveAttribute('aria-selected', 'true');
  await expect(branch).toHaveAttribute('aria-level', '2');
  await expect(page.getByTestId('final-answer').getByText('You said: hello')).toBeVisible();
  await page.screenshot({ path: join(shots, 'branch.png') });
  await branch.hover();
  await page.getByRole('button', { name: 'More actions for chat (branch)' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(branch).toHaveCount(0);
});

test('Fork from here on an earlier turn opens a fork holding the conversation up to that turn', async ({
  page,
  server,
}) => {
  await createSession(server.url, 'chat');
  await openSession(page, 'chat');
  await send(page, 'hello');
  await expect(page.getByTestId('final-answer').getByText('You said: hello')).toBeVisible();
  await send(page, 'second');
  await expect(page.getByTestId('final-answer').getByText('You said: second')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fork from here' })).toHaveCount(2);
  await page.screenshot({ path: join(shots, 'fork-from-here-before.png') });
  await page.getByRole('button', { name: 'Fork from here' }).first().click();
  const fork = page.getByRole('treeitem').filter({ hasText: 'chat (branch)' });
  await expect(fork).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('final-answer').getByText('You said: hello')).toBeVisible();
  await expect(page.getByText('You said: second')).toHaveCount(0);
  // The fork carries on from that turn as a conversation of its own.
  await send(page, 'another way');
  await expect(page.getByTestId('final-answer').getByText('You said: another way')).toBeVisible();
  await expect(page.getByTestId('final-answer')).toHaveCount(2);
  await page.screenshot({ path: join(shots, 'fork-from-here-after.png') });
  // The fork's first turn is inherited from the chat it came from, and can be forked from too.
  await page.getByRole('button', { name: 'Fork from here' }).first().click();
  const forkOfFork = page.getByRole('treeitem').filter({ hasText: 'chat (branch) (branch)' });
  await expect(forkOfFork).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('final-answer')).toHaveCount(1);
  await expect(page.getByTestId('final-answer').getByText('You said: hello')).toBeVisible();
});
