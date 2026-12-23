// The Chat / Terminal switch: a node turns from the workbench's chat into a terminal with Claude Code open on the same
// conversation (the fake engine's command line here), and back. What is typed in one shows in the other.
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
  const views = page.getByRole('radiogroup', { name: 'Chat or terminal' });
  await expect(views.getByRole('radio', { name: 'Chat' })).toBeChecked();

  await send(page, 'from the chat');
  await expect(page.getByTestId('final-answer').getByText('You said: from the chat')).toBeVisible();

  // The terminal opens Claude Code on the same conversation by itself, in place of the chat and prompt box.
  await views.getByRole('radio', { name: 'Terminal' }).click();
  const terminal = page.getByTestId('panel-terminal');
  const screen = terminal.getByTestId('terminal-screen');
  await expect(screen.getByText('Fake Claude Code, conversation', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Message')).toHaveCount(0);
  await expect(terminal.getByRole('radio', { name: 'Terminal' })).toBeChecked();
  await screen.click();
  await page.keyboard.type('from the terminal');
  await page.keyboard.press('Enter');
  await expect(screen.getByText('You said: from the terminal', { exact: false })).toBeVisible();
  // The tree shows it as a terminal now.
  await page.getByRole('treeitem', { selected: true }).getByTestId('tree-row-icon').hover();
  await expect(page.getByRole('tooltip')).toHaveText('Terminal');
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

  // The terminal resumes the conversation it saved before. Leaving Claude Code leaves a shell.
  await views.getByRole('radio', { name: 'Terminal' }).click();
  await expect(screen.getByText('(2 earlier messages)', { exact: false })).toBeVisible();
  await screen.click();
  await page.keyboard.type('/exit');
  await page.keyboard.press('Enter');
  await page.keyboard.type('echo shell-$((40+2))');
  await page.keyboard.press('Enter');
  await expect(screen.getByText('shell-42', { exact: false }).last()).toBeVisible();
});

test('Claude Code started by hand in a terminal can go on as a chat, and back', async ({ page, server }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'New node', exact: true }).click();
  await page.getByLabel('Name for New node').fill('Website');
  await page.getByLabel('Name for New node').press('Enter');
  await page.getByRole('treeitem').getByRole('button', { name: 'Website', exact: true }).click();
  await page.getByRole('button', { name: /Start a terminal/ }).click();
  const terminal = page.getByTestId('panel-terminal');
  const screen = terminal.getByTestId('terminal-screen');
  const toChat = terminal.getByRole('radio', { name: 'Chat' });
  await expect(toChat).toBeDisabled();
  await expect(terminal.getByTitle('Run claude in this terminal', { exact: false })).toBeVisible();

  // Claude Code runs in a folder of the user's choosing; the node learns its session id at the first message.
  await screen.click();
  await page.keyboard.type(`cd ${server.repoDir}`);
  await page.keyboard.press('Enter');
  await page.keyboard.type('claude');
  await page.keyboard.press('Enter');
  await expect(screen.getByText('Fake Claude Code, conversation', { exact: false })).toBeVisible();
  await expect(toChat).toBeDisabled();
  await page.keyboard.type('hello by hand');
  await page.keyboard.press('Enter');
  await expect(screen.getByText('You said: hello by hand', { exact: false })).toBeVisible();
  await expect(toChat).toBeEnabled();
  await page.screenshot({ path: join(shots, 'claude-in-terminal.png') });

  await toChat.click();
  const conversation = page.getByTestId('panel-conversation');
  await expect(conversation.getByText('You said: hello by hand', { exact: true })).toBeVisible();
  // It works on in the folder Claude Code was in, on the same session id.
  await expect(page.getByTestId('panel-composer').getByText('app', { exact: false }).first()).toBeVisible();
  await page.screenshot({ path: join(shots, 'terminal-as-chat.png') });
  await send(page, 'now from the chat');
  await expect(conversation.getByText('You said: now from the chat', { exact: true })).toBeVisible();

  await conversation.getByRole('radio', { name: 'Terminal' }).click();
  await expect(screen.getByText('earlier messages)', { exact: false })).toBeVisible();
  await expect(page.getByRole('treeitem')).toHaveText([/Website/]);
});

test('what a node was turned into is kept on the server, so a reload shows the same', async ({ page, server }) => {
  await createSession(server.url, 'kept');
  await openChat(page, 'kept');
  await page.getByRole('radiogroup', { name: 'Chat or terminal' }).getByRole('radio', { name: 'Terminal' }).click();
  await expect(page.getByTestId('panel-terminal').getByTestId('terminal-screen')).toBeVisible();
  await openChat(page, 'kept');
  const screen = page.getByTestId('panel-terminal').getByTestId('terminal-screen');
  await expect(screen.getByText('Fake Claude Code, conversation', { exact: false })).toBeVisible();
});

test('the switch waits while a turn is running', async ({ page, server }) => {
  await createSession(server.url, 'busy');
  await openChat(page, 'busy');
  await send(page, 'take a while');
  const terminalView = page
    .getByRole('radiogroup', { name: 'Chat or terminal' })
    .getByRole('radio', { name: 'Terminal' });
  await expect(terminalView).toBeDisabled();
  await expect(page.getByTestId('final-answer').getByText('You said: take a while')).toBeVisible();
  await expect(terminalView).toBeEnabled();
});
