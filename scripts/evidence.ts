// Records UI evidence for a pull request: boots the real server (fake engine) in a temp XDG home,
// then drives the built UI in Chromium through the main flows (add a node, add a nested node, add
// a terminal, start a chat and send a message) while recording a video, and saves a screenshot at
// each step. Run `pnpm build` first. Writes to test-results/evidence/. Set CHROMIUM_PATH to use a
// locally installed browser. Needs no credentials and spends no tokens.
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';

const root = join(import.meta.dirname, '..');
const out = join(root, 'test-results/evidence');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const home = mkdtempSync(join(tmpdir(), 'iw-evidence-'));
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

function startServer(): { child: ChildProcess; url: Promise<string> } {
  const { ANTHROPIC_API_KEY: _, ...env } = process.env;
  const child = spawn(process.execPath, [join(root, 'packages/server/src/main.ts')], {
    env: { ...env, ...xdg },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const url = new Promise<string>((resolve, reject) => {
    const onData = (chunk: Buffer) => {
      output += chunk;
      const match = output.match(/listening (http:\/\/\S+)/);
      if (match?.[1]) resolve(match[1]);
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('exit', (code) => reject(new Error(`server exited with ${code}:\n${output}`)));
  });
  return { child, url };
}

let shot = 0;
async function step(page: Page, name: string) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  shot += 1;
  await page.screenshot({ path: join(out, `${String(shot).padStart(2, '0')}-${name}.png`) });
  console.log(`  ✓ ${name}`);
}

/** Types into a field a key at a time, so the video shows it being typed. */
async function type(page: Page, label: string, text: string) {
  await page.getByLabel(label).pressSequentially(text, { delay: 45 });
}

const server = startServer();
const base = await server.url;
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const size = { width: 1400, height: 800 };
  const context = await browser.newContext({ viewport: size, recordVideo: { dir: out, size } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(base);
  await page.getByText('Connected').waitFor();
  await step(page, 'empty');

  // A node: a new initiative, named in place.
  await page.getByRole('button', { name: 'New initiative' }).click();
  await type(page, 'New initiative name', 'Website redesign');
  await page.getByLabel('New initiative name').press('Enter');
  const initiative = page.getByRole('treeitem').filter({ hasText: 'Website redesign' });
  await initiative.waitFor();
  await step(page, 'add-node');

  // Nested nodes: a group inside the initiative, then a group inside that group.
  await initiative.hover();
  await page.getByRole('button', { name: 'New group in Website redesign' }).click();
  await type(page, 'New group name', 'Landing page');
  await page.getByLabel('New group name').press('Enter');
  const group = page.getByRole('treeitem').filter({ hasText: 'Landing page' });
  await group.waitFor();
  await group.hover();
  await page.getByRole('button', { name: 'New group in Landing page' }).click();
  await type(page, 'New group name', 'Hero section');
  await page.getByLabel('New group name').press('Enter');
  await page.getByRole('treeitem').filter({ hasText: 'Hero section' }).waitFor();
  await step(page, 'add-nested-node');

  // A terminal node in the initiative: a real shell.
  await initiative.hover();
  await page.getByRole('button', { name: 'New terminal in Website redesign' }).click();
  const screen = page.getByTestId('terminal-screen');
  await screen.waitFor();
  await screen.click();
  await page.keyboard.type('echo hello from the terminal', { delay: 45 });
  await page.keyboard.press('Enter');
  await screen.getByText('hello from the terminal', { exact: false }).last().waitFor();
  await step(page, 'add-terminal');

  // A chat: a new session in the nested group, then a message sent from the prompt box.
  const hero = page.getByRole('treeitem').filter({ hasText: 'Hero section' });
  await hero.hover();
  await page.getByRole('button', { name: 'New session in Hero section' }).click();
  await page.getByTestId('panel-composer').waitFor();
  await step(page, 'new-chat');
  await page.getByLabel('Message').click();
  await type(page, 'Message', 'Sketch three layouts for the hero section');
  await step(page, 'chat-typed');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByRole('button', { name: 'Stop', exact: true }).waitFor();
  await page.screenshot({ path: join(out, `${String(++shot).padStart(2, '0')}-chat-running.png`) });
  console.log('  ✓ chat-running');
  await page.getByTestId('final-answer').getByText('You said:', { exact: false }).waitFor();
  await step(page, 'chat-answered');
  await page.getByTestId('panel-composer').screenshot({ path: join(out, 'prompt-box.png') });

  const video = page.video();
  await context.close();
  const path = await video?.path();
  if (path) renameSync(path, join(out, 'flow.webm'));
  console.log(`evidence written to ${out}`);
} finally {
  await browser.close();
  server.child.kill('SIGTERM');
}
