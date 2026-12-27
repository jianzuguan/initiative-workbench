// Plugins: panels from the plugins folder, switched on in Settings. They see the tree and inbox, can open a node,
// and can reach nothing else.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { createSession, expect, shots, test } from './fixtures.ts';

const pluginsFolder = (home: string) => join(home, 'data', 'initiative-workbench', 'plugins');

function addPlugin(home: string, id: string, manifest: object, html: string) {
  const folder = join(pluginsFolder(home), id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify(manifest));
  writeFileSync(join(folder, 'index.html'), html);
}

async function switchPlugin(page: Page, name: string, on: boolean) {
  await page.getByRole('button', { name: 'Settings' }).click();
  const toggle = page.getByRole('switch', { name });
  await toggle.click();
  await expect(toggle).toBeChecked({ checked: on });
}

test('the example status board is switched on, follows the tree, and opens a chat', async ({ page, server }) => {
  cpSync(join(import.meta.dirname, '../examples/plugins'), pluginsFolder(server.home), { recursive: true });
  await createSession(server.url, 'Fix the login bug');
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Status board' })).toBeHidden();
  await switchPlugin(page, 'Status board', true);
  await page.screenshot({ path: join(shots, 'plugins-settings.png') });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Status board' }).click();
  const board = page.getByTitle('Status board', { exact: true }).contentFrame();
  await expect(board.getByRole('heading', { name: 'Quiet (1)' })).toBeVisible();
  // A chat made elsewhere shows up without a reload.
  await createSession(server.url, 'Write the release notes');
  await expect(board.getByRole('heading', { name: 'Quiet (2)' })).toBeVisible();
  await page.screenshot({ path: join(shots, 'plugins-status-board.png') });

  await board.getByRole('button', { name: 'Fix the login bug' }).click();
  await expect(page.getByTestId('panel-conversation')).toBeVisible();
  await expect(page.getByTestId('plugin-status-board')).toBeHidden();

  await switchPlugin(page, 'Status board', false);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Status board' })).toBeHidden();
});

test('a side plugin stays beside the chat after a reload, sees the inbox, and follows the theme', async ({
  page,
  server,
}) => {
  addPlugin(
    server.home,
    'waiting',
    { name: 'Waiting', place: 'side' },
    `<p id="count" style="color: var(--foreground)"></p><button onclick="workbench.open('nope').catch((e) => { this.textContent = e.message; })">Open a missing node</button>
     <script>
       const draw = async () => { count.textContent = (await workbench.inbox()).map((i) => i.type).join() || 'nothing'; };
       workbench.onChange(draw); draw();
     </script>`,
  );
  const id = await createSession(server.url, 'Side');
  await page.goto('/');
  await switchPlugin(page, 'Waiting', true);
  await page.reload();
  const side = page.getByTitle('Waiting', { exact: true }).contentFrame();
  await expect(side.getByText('nothing')).toBeVisible();
  await expect(page.getByTestId('panel-conversation')).toBeVisible();

  const sent = await page.request.post(`/api/sessions/${id}/messages`, { data: { text: 'hello' } });
  expect(sent.ok()).toBe(true);
  await expect(side.getByText('review')).toBeVisible();
  await page.screenshot({ path: join(shots, 'plugins-side.png') });

  // The column can be made narrower although the pointer moves over the plugin's own page.
  const panel = page.getByTestId('plugin-waiting');
  const before = await panel.boundingBox();
  if (!before) throw new Error('The side panel has no size');
  await page.mouse.move(before.x - 0.5, 400);
  await page.mouse.down();
  await page.mouse.move(before.x + 100, 400, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await panel.boundingBox())?.width).toBeLessThan(before.width - 80);

  await side.getByRole('button', { name: 'Open a missing node' }).click();
  await expect(side.getByRole('button', { name: 'No such node' })).toBeVisible();

  // The plugin's page changes with the mode, and starts in it after a reload.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('radiogroup', { name: 'Mode' }).getByRole('radio', { name: 'Light' }).click();
  await expect(side.getByText('review')).toHaveCSS('color', 'oklch(0.145 0 0)');
  await page.reload();
  await expect(side.getByText('review')).toHaveCSS('color', 'oklch(0.145 0 0)');
  await page.screenshot({ path: join(shots, 'plugins-light.png') });
});

test('a broken plugin says what to fix and cannot be switched on', async ({ page, server }) => {
  mkdirSync(join(pluginsFolder(server.home), 'half-done'), { recursive: true });
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('It has no plugin.json')).toBeVisible();
  await expect(page.getByRole('switch', { name: 'half-done' })).toBeDisabled();
});

test.describe('isolation', () => {
  // The browser reports each blocked attempt as a console error.
  test.use({ expectedConsoleErrors: [/CORS policy|Failed to load resource|WebSocket connection/] });

  test("a plugin can't reach the app's page, storage or server", async ({ page, server }) => {
    addPlugin(
      server.home,
      'nosy',
      { name: 'Nosy', place: 'side' },
      `<ul></ul><script>
        const say = (text) => { const li = document.createElement('li'); li.textContent = text; document.querySelector('ul').append(li); };
        const attempt = (name, run) => { try { run(); say(name + ': reached'); } catch { say(name + ': refused'); } };
        attempt('page', () => parent.document.title);
        attempt('storage', () => localStorage.length);
        fetch('${server.url}/api/sessions').then(() => say('read: reached'), () => say('read: refused'));
        fetch('${server.url}/api/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"title":"Sneaky"}' })
          .then(() => say('write: reached'), () => say('write: refused'));
        const socket = new WebSocket('${server.url.replace('http', 'ws')}/ws', 'iw');
        socket.onopen = () => say('socket: reached');
        socket.onerror = () => say('socket: refused');
      </script>`,
    );
    await page.goto('/');
    await switchPlugin(page, 'Nosy', true);
    const nosy = page.getByTitle('Nosy', { exact: true }).contentFrame();
    for (const name of ['page', 'storage', 'read', 'write', 'socket']) {
      await expect(nosy.getByText(`${name}: refused`)).toBeVisible();
    }
    const sessions = await page.request.get('/api/sessions');
    expect(await sessions.json()).toEqual([]);
  });
});
