// A chat's Chat / Terminal switch: the same conversation as the workbench's chat or as Claude Code
// itself in a terminal (the fake engine's command line here). What is typed in one shows in the other.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createSession, expect, shots, test } from './fixtures.ts';

async function openChat(page: Page, title: string) {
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

test('a chat switches to Claude Code in a terminal and back, keeping one conversation', async ({ page, server }) => {
  await createSession(server.url, 'chat');
  await openChat(page, 'chat');
  const views = page.getByRole('radiogroup', { name: 'Chat view' });
  await expect(views.getByRole('radio', { name: 'Chat' })).toBeChecked();

  await send(page, 'from the chat');
  await expect(page.getByTestId('final-answer').getByText('You said: from the chat')).toBeVisible();

  // The terminal view runs the engine's command line on the same conversation, in place of the chat and prompt box.
  await views.getByRole('radio', { name: 'Terminal' }).click();
  const terminal = page.getByTestId('panel-chat-terminal');
  const screen = terminal.getByTestId('terminal-screen');
  await expect(screen.getByText('Fake Claude Code, conversation', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Message')).toHaveCount(0);
  await expect(terminal.getByRole('radio', { name: 'Terminal' })).toBeChecked();
  await screen.click();
  await page.keyboard.type('from the terminal');
  await page.keyboard.press('Enter');
  await expect(screen.getByText('You said: from the terminal', { exact: false })).toBeVisible();
  await page.screenshot({ path: join(shots, 'chat-view-terminal.png') });

  // Back in the chat, the turn typed in the terminal is part of the conversation.
  await terminal.getByRole('radio', { name: 'Chat' }).click();
  const conversation = page.getByTestId('panel-conversation');
  await expect(conversation.getByText('from the chat', { exact: true })).toBeVisible();
  await expect(conversation.getByText('from the terminal', { exact: true })).toBeVisible();
  await expect(conversation.getByText('You said: from the terminal', { exact: true })).toBeVisible();
  await page.screenshot({ path: join(shots, 'chat-view-chat.png') });

  // The chat carries on with the same conversation.
  await send(page, 'and the chat again');
  await expect(conversation.getByText('You said: and the chat again', { exact: true })).toBeVisible();
  await expect(conversation.getByText('from the terminal', { exact: true })).toBeVisible();

  // The terminal view resumes the conversation it saved before.
  await views.getByRole('radio', { name: 'Terminal' }).click();
  await expect(screen.getByText('(2 earlier messages)', { exact: false })).toBeVisible();
});

test('the view is kept on the server, so a reload opens the chat where it was', async ({ page, server }) => {
  await createSession(server.url, 'kept');
  await openChat(page, 'kept');
  await page.getByRole('radiogroup', { name: 'Chat view' }).getByRole('radio', { name: 'Terminal' }).click();
  await expect(page.getByTestId('panel-chat-terminal').getByTestId('terminal-screen')).toBeVisible();
  await openChat(page, 'kept');
  const screen = page.getByTestId('panel-chat-terminal').getByTestId('terminal-screen');
  await expect(screen.getByText('Fake Claude Code, conversation', { exact: false })).toBeVisible();
});

test('the switch waits while a turn is running', async ({ page, server }) => {
  await createSession(server.url, 'busy');
  await openChat(page, 'busy');
  await send(page, 'take a while');
  const terminalView = page.getByRole('radiogroup', { name: 'Chat view' }).getByRole('radio', { name: 'Terminal' });
  await expect(terminalView).toBeDisabled();
  await expect(page.getByTestId('final-answer').getByText('You said: take a while')).toBeVisible();
  await expect(terminalView).toBeEnabled();
});
