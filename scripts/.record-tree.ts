// Records the tree panel flows for PR evidence. Not part of the repo.
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const root = join(import.meta.dirname, '..');
const out = process.argv[2] ?? '/tmp/evidence';
mkdirSync(out, { recursive: true });
const home = mkdtempSync(join(tmpdir(), 'iw-rec-'));
const xdg = {
  XDG_CONFIG_HOME: join(home, 'config'),
  XDG_DATA_HOME: join(home, 'data'),
  XDG_STATE_HOME: join(home, 'state'),
  XDG_CACHE_HOME: join(home, 'cache'),
};
mkdirSync(join(xdg.XDG_CONFIG_HOME, 'initiative-workbench'), { recursive: true });
writeFileSync(
  join(xdg.XDG_CONFIG_HOME, 'initiative-workbench', 'config.json'),
  JSON.stringify({ port: 0, engine: 'fake' }),
);
const { ANTHROPIC_API_KEY: _, ...env } = process.env;
const child: ChildProcess = spawn(process.execPath, [join(root, 'packages/server/src/main.ts')], {
  env: { ...env, ...xdg },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const url = await new Promise<string>((resolve) => {
  let buf = '';
  const on = (c: Buffer) => {
    buf += c;
    const m = buf.match(/listening (http:\/\/\S+)/);
    if (m?.[1]) resolve(m[1]);
  };
  child.stdout?.on('data', on);
  child.stderr?.on('data', on);
});

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const size = { width: 1280, height: 760 };
const context = await browser.newContext({ viewport: size, recordVideo: { dir: out, size } });
const page = await context.newPage();
await page.goto(url);
await page.getByTestId('panel-tree').waitFor();
const pause = (ms = 700) => page.waitForTimeout(ms);
const slowType = async (label: string, text: string) => {
  const field = page.getByLabel(label);
  await field.pressSequentially(text, { delay: 60 });
  await pause(300);
  await field.press('Enter');
};
await pause(1000);

// 1. A node: created at once as "New node", then renamed in place.
await page.getByRole('button', { name: 'New node', exact: true }).hover();
await pause();
await page.getByRole('button', { name: 'New node', exact: true }).click();
await pause(900);
await slowType('Name for New node', 'Website');
const website = page.getByRole('treeitem').filter({ hasText: 'Website' });
await pause(900);

// 2. A nested node inside it.
await website.hover();
await pause();
await page.getByRole('button', { name: 'New node in Website' }).hover();
await pause();
await page.getByRole('button', { name: 'New node in Website' }).click();
await pause(900);
await slowType('Name for New node', 'Landing page');
const landing = page.getByRole('treeitem').filter({ hasText: 'Landing page' });
await pause(900);

// 3. A terminal in the nested node.
await landing.hover();
await pause();
await page.getByRole('button', { name: 'More actions for Landing page' }).click();
await pause();
await page.getByRole('menuitem', { name: 'New terminal' }).hover();
await pause();
await page.getByRole('menuitem', { name: 'New terminal' }).click();
const screen = page.getByTestId('terminal-screen');
await screen.waitFor();
await pause(800);
await screen.click();
await page.keyboard.type('pwd', { delay: 80 });
await page.keyboard.press('Enter');
await pause(1500);

// 4. A chat in the nested node, with one message.
await landing.hover();
await pause();
await page.getByRole('button', { name: 'New chat in Landing page' }).hover();
await pause();
await page.getByRole('button', { name: 'New chat in Landing page' }).click();
await pause(900);
await page.getByLabel('Message').pressSequentially('Draft the hero section', { delay: 50 });
await pause(400);
await page.getByLabel('Message').press('Control+Enter');
await page.getByTestId('final-answer').waitFor({ timeout: 10_000 });
await page.mouse.move(640, 700);
await pause(2000);
await page.screenshot({ path: join(out, 'tree-after.png') });

// The UI diagram: the real page with each part outlined and labelled.
await page.evaluate(() => {
  const parts: [string, string, string][] = [
    ['panel-tree', 'Tree panel (TreePanel): nodes, chats, terminals', '#22c55e'],
    ['panel-inbox', 'Inbox panel', '#eab308'],
    ['panel-conversation', 'Conversation panel', '#3b82f6'],
    ['panel-composer', 'Composer', '#a855f7'],
    ['panel-terminal', 'Terminal panel', '#ef4444'],
  ];
  for (const [id, label, colour] of parts) {
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      left: `${r.left + 3}px`,
      top: `${r.top + 3}px`,
      width: `${r.width - 6}px`,
      height: `${r.height - 6}px`,
      border: `3px solid ${colour}`,
      borderRadius: '8px',
      zIndex: '9999',
      pointerEvents: 'none',
    });
    const tag = document.createElement('div');
    tag.textContent = label;
    Object.assign(tag.style, {
      position: 'absolute',
      right: '6px',
      bottom: '6px',
      background: colour,
      color: '#000',
      font: '600 13px system-ui',
      padding: '3px 8px',
      borderRadius: '6px',
    });
    box.append(tag);
    document.body.append(box);
  }
});
await page.screenshot({ path: join(out, 'ui-diagram.png') });
const video = page.video();
await context.close();
await video?.saveAs(join(out, 'tree-flow.webm'));
await browser.close();
child.kill('SIGTERM');
