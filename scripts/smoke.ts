// End-to-end smoke test: boots the real server (fake engine) in a temp XDG home,
// drives it over HTTP and WebSocket, then loads the built UI in headless Chromium.
// Run `pnpm build` first. Set CHROMIUM_PATH to use a locally installed browser.
import assert from 'node:assert/strict';
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServerMessage, Session, StoredEvent } from '@iw/shared';
import { chromium } from 'playwright-core';
import WebSocket from 'ws';

const root = join(import.meta.dirname, '..');
const home = mkdtempSync(join(tmpdir(), 'iw-smoke-'));
// A small git repo for the branch and worktree steps.
const repoDir = join(home, 'app');
mkdirSync(repoDir);
const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.com', ...args], { cwd: repoDir });
git('init', '-q', '-b', 'main');
writeFileSync(join(repoDir, 'README.md'), 'smoke\n');
git('add', '.');
git('commit', '-q', '-m', 'first');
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

function startServer(extraEnv: Record<string, string> = {}): { child: ChildProcess; url: Promise<string> } {
  const { ANTHROPIC_API_KEY: _, ...env } = process.env;
  const child = spawn(process.execPath, [join(root, 'packages/server/src/main.ts')], {
    env: { ...env, ...xdg, ...extraEnv },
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

function stop(child: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
  });
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { 'content-type': 'application/json' } });
  assert.ok(response.ok, `${init?.method ?? 'GET'} ${url} → ${response.status}`);
  return (await response.json()) as T;
}

/** Subscribes to a session and resolves with its events once `done` returns true. */
function collect(base: string, sessionId: string, afterSeq: number, done: (events: StoredEvent[]) => boolean) {
  const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`);
  const events: StoredEvent[] = [];
  const finished = new Promise<StoredEvent[]>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out; got ${events.length} events`)), 10_000);
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === 'event') events.push(message.event);
      if (done(events)) {
        clearTimeout(timer);
        socket.close();
        resolve(events);
      }
    });
  });
  const opened = new Promise<void>((resolve) =>
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'subscribe', sessionId, afterSeq }));
      resolve();
    }),
  );
  return { opened, finished };
}

const turnDone = (events: StoredEvent[]) =>
  events.some((e) => e.body.type === 'final') && events.at(-1)?.body.type === 'status';

async function step(name: string, run: () => Promise<void>) {
  const started = Date.now();
  await run();
  console.log(`  ✓ ${name} (${Date.now() - started}ms)`);
}

console.log('smoke');
let server = startServer();
let base = await server.url;
let sessionId = '';
let total = 0;

try {
  await step('health', async () => {
    const health = await json<{ ok: boolean; engine: string }>(`${base}/api/health`);
    assert.deepEqual([health.ok, health.engine], [true, 'fake']);
  });

  await step('refuses requests a web page could forge', async () => {
    const forged = await fetch(`${base}/api/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{"title":"x","kind":"terminal"}',
    });
    assert.equal(forged.status, 403);
    const crossSite = await fetch(`${base}/api/sessions`, { headers: { origin: 'https://evil.example' } });
    assert.equal(crossSite.status, 403);
    const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`, {
      headers: { origin: 'https://evil.example' },
    } as never);
    await new Promise<void>((resolve, reject) => {
      socket.onerror = () => resolve();
      socket.onopen = () => reject(new Error('a cross-site WebSocket was accepted'));
    });
  });

  await step('session turn streams over WebSocket in order', async () => {
    sessionId = (await json<Session>(`${base}/api/sessions`, { method: 'POST', body: '{"title":"smoke"}' })).id;
    const live = collect(base, sessionId, 0, turnDone);
    await live.opened;
    await json(`${base}/api/sessions/${sessionId}/messages`, { method: 'POST', body: '{"text":"hello"}' });
    const events = await live.finished;
    total = events.length;
    assert.deepEqual(
      events.map((e) => e.seq),
      events.map((_, i) => i + 1),
    );
    assert.ok(events.some((e) => e.body.type === 'text' && e.body.text === 'You said: hello'));
  });

  await step('reconnect with afterSeq replays only the rest', async () => {
    const replay = collect(base, sessionId, 3, (events) => events.length >= total - 3);
    const events = await replay.finished;
    assert.deepEqual(
      events.map((e) => e.seq),
      Array.from({ length: total - 3 }, (_, i) => i + 4),
    );
  });

  await step('sessions and events survive a server restart', async () => {
    await stop(server.child);
    server = startServer();
    base = await server.url;
    const session = await json<Session>(`${base}/api/sessions/${sessionId}`);
    assert.equal(session.status, 'ready_for_review');
    // Shutdown adds a 'stopped' status event after the turn; the turn itself must be intact.
    const events = await json<StoredEvent[]>(`${base}/api/sessions/${sessionId}/events`);
    assert.ok(events.length >= total, `expected at least ${total} events, got ${events.length}`);
  });

  await step('UI shell renders four panels and runs a turn; catalogue renders', async () => {
    // A fake microphone, allowed without a prompt, so voice input can record.
    const browser = await chromium.launch({
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    });
    try {
      const page = await browser.newPage({ viewport: { width: 1400, height: 800 } });
      const errors: string[] = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base);
      for (const panel of ['tree', 'inbox', 'conversation', 'composer']) {
        await page.getByTestId(`panel-${panel}`).waitFor();
      }
      await page.getByText('Connected').waitFor();
      // Herdr-style layout: the tree sits above the inbox in the left column.
      const treeBox = await page.getByTestId('panel-tree').boundingBox();
      const inboxBox = await page.getByTestId('panel-inbox').boundingBox();
      assert.ok(
        treeBox && inboxBox && inboxBox.y > treeBox.y && Math.abs(inboxBox.x - treeBox.x) < 2,
        'tree over inbox',
      );
      // Make an initiative in place, then start a session inside it.
      await page.getByRole('button', { name: 'New initiative' }).click();
      await page.getByLabel('New initiative name').fill('Smoke initiative');
      await page.getByLabel('New initiative name').press('Enter');
      const initiative = page.getByRole('treeitem').filter({ hasText: 'Smoke initiative' });
      await initiative.waitFor();
      await initiative.hover();
      await page.getByRole('button', { name: 'New session in Smoke initiative' }).click();
      await page.getByRole('treeitem', { level: 2, selected: true }).waitFor();
      // Drag the API-made session out of Unsorted into the initiative; Unsorted disappears once empty.
      const loose = page.getByRole('treeitem').filter({ has: page.getByText('smoke', { exact: true }) });
      await loose.dragTo(initiative);
      await page.getByRole('treeitem', { name: 'Unsorted' }).waitFor({ state: 'detached', timeout: 10_000 });
      assert.equal(await loose.getAttribute('aria-level'), '2');
      // Register a repo, add a feature, and put a branch on it: it shows with no PR yet.
      await page.getByRole('button', { name: 'Add repo' }).click();
      await page.getByLabel('Repo folder, e.g. /home/me/code/app').fill(repoDir);
      await page.getByLabel('Repo folder, e.g. /home/me/code/app').press('Enter');
      await initiative.hover();
      await page.getByRole('button', { name: 'New feature in Smoke initiative' }).click();
      await page.getByLabel('New feature name').fill('Smoke feature');
      await page.getByLabel('New feature name').press('Enter');
      const feature = page.getByRole('treeitem').filter({ hasText: 'Smoke feature' });
      await feature.hover();
      await page.getByRole('button', { name: 'Add branch to Smoke feature' }).click();
      await page.getByLabel('Branch name').fill('smoke/branch');
      await page.getByLabel('Branch name').press('Enter');
      const branch = page.getByRole('treeitem').filter({ hasText: 'smoke/branch' });
      await branch.getByText('no PR').waitFor();
      assert.equal(await branch.getAttribute('aria-level'), '3');
      // Its own worktree, made by the app; closing it previews what happens, then deletes the folder.
      await branch.hover();
      await page.getByRole('button', { name: 'Create worktree for smoke/branch' }).click();
      await branch.hover();
      await page.getByRole('button', { name: 'Close workspace smoke/branch' }).click();
      const closeDialog = page.getByRole('dialog', { name: 'Close workspace: smoke/branch' });
      await closeDialog.getByText('Deletes the folder', { exact: false }).waitFor();
      const worktreeDir = join(home, 'data', 'initiative-workbench', 'worktrees');
      assert.ok(existsSync(worktreeDir));
      await closeDialog.screenshot({ path: join(root, 'test-results/close-workspace.png') });
      await closeDialog.getByRole('button', { name: 'Close workspace' }).click();
      await closeDialog.waitFor({ state: 'detached' });
      await branch.hover();
      await page.getByRole('button', { name: 'Create worktree for smoke/branch' }).waitFor();
      assert.equal(
        execFileSync('git', ['worktree', 'list'], { cwd: repoDir, encoding: 'utf8' }).trim().split('\n').length,
        1,
      );
      // A second way to go: a direction holds its own features; choosing it marks it.
      await initiative.hover();
      await page.getByRole('button', { name: 'New direction in Smoke initiative' }).click();
      await page.getByLabel('New direction name').fill('Smoke direction');
      await page.getByLabel('New direction name').press('Enter');
      const direction = page.getByRole('treeitem').filter({ hasText: 'Smoke direction' });
      await direction.getByText('exploring').waitFor();
      assert.equal(await direction.getAttribute('aria-level'), '2');
      await direction.hover();
      await page.getByRole('button', { name: 'Choose Smoke direction' }).click();
      await direction.getByText('chosen').waitFor();
      await direction.hover();
      await page.getByRole('button', { name: 'New feature in Smoke direction' }).click();
      await page.getByLabel('New feature name').fill('Direction feature');
      await page.getByLabel('New feature name').press('Enter');
      const directionFeature = page.getByRole('treeitem').filter({ hasText: 'Direction feature' });
      await directionFeature.waitFor();
      assert.equal(await directionFeature.getAttribute('aria-level'), '3');
      await page.mouse.move(0, 0);
      await page.getByTestId('panel-tree').screenshot({ path: 'test-results/directions.png' });
      // The conversation title bar shows where the session works. Make its folder a git repo on a
      // branch: the id appears once the first message starts the Claude session, and the branch with it.
      const place = page.getByTestId('session-place');
      const sessions = await json<Session[]>(`${base}/api/sessions`);
      const selected = sessions.find((s) => s.initiativeId && s.title !== 'smoke');
      assert.ok(selected, 'the session made in the initiative');
      assert.equal(await place.getByTestId('session-place-id').textContent(), 'not started');
      assert.equal(await place.getByTestId('session-place-folder').textContent(), selected.cwd);
      await place.getByTestId('session-place-branch').getByText('not a git repo').waitFor();
      execFileSync('git', ['init', '-q', '-b', 'smoke/chat-header'], { cwd: selected.cwd });
      await page.getByLabel('Message').fill('from the browser');
      await page.getByLabel('Message').press('Control+Enter');
      // The answer is typed live, then the finished answer replaces the draft.
      const draft = page.getByTestId('live-draft');
      await draft.getByText('You said:').waitFor({ timeout: 10_000 });
      // The answer is highlighted; the working-out (the Echo tool call) is folded until clicked.
      const answer = page.getByTestId('final-answer');
      await answer.getByText('You said: from the browser').waitFor({ timeout: 10_000 });
      assert.equal(await draft.count(), 0, 'the draft should be gone once the answer arrives');
      await place.getByTestId('session-place-id').getByText(`fake-${selected.id}`).waitFor({ timeout: 10_000 });
      await place.getByTestId('session-place-branch').getByText('smoke/chat-header').waitFor({ timeout: 10_000 });
      await page.getByTestId('panel-conversation').screenshot({ path: join(root, 'test-results/session-place.png') });
      const working = page.getByTestId('working-out');
      const tool = working.getByText('Echo', { exact: true });
      assert.equal(await tool.isVisible(), false, 'working-out should start collapsed');
      await working.getByRole('button', { expanded: false }).click();
      await tool.waitFor();
      assert.equal(await working.getByRole('button').getAttribute('aria-expanded'), 'true');

      // The inbox: a tool call that needs permission waits there until allowed; finished turns wait for review.
      const inbox = page.getByTestId('panel-inbox');
      await page.getByLabel('Message').fill('go [ask]');
      await page.getByLabel('Message').press('Control+Enter');
      const request = inbox.getByTestId('inbox-permission');
      await request.waitFor({ timeout: 10_000 });
      await page.screenshot({ path: join(root, 'test-results/inbox-permission.png') });
      await request.getByRole('button', { name: 'Allow', exact: true }).click();
      await request.waitFor({ state: 'detached', timeout: 10_000 });
      await page.getByTestId('final-answer').getByText('You said: go [ask]').waitFor({ timeout: 10_000 });
      const reviews = inbox.getByTestId('inbox-review');
      await reviews.first().waitFor({ timeout: 10_000 });
      const before = await reviews.count();
      await reviews.first().getByRole('button', { name: 'Done' }).click();
      await page.waitForFunction(
        (n) => document.querySelectorAll('[data-testid="panel-inbox"] [data-testid="inbox-review"]').length === n - 1,
        before,
      );
      // The same, from the keyboard: i jumps to the inbox, y allows, e marks the review done.
      await page.getByLabel('Message').fill('again [ask]');
      await page.getByLabel('Message').press('Control+Enter');
      await request.waitFor({ timeout: 10_000 });
      await page.getByLabel('Message').blur();
      await page.keyboard.press('i');
      await page.waitForFunction(() => document.activeElement?.getAttribute('data-testid') === 'inbox-permission');
      await inbox.screenshot({ path: join(root, 'test-results/inbox-keys.png') });
      await page.keyboard.press('y');
      await request.waitFor({ state: 'detached', timeout: 10_000 });
      await page.getByTestId('final-answer').getByText('You said: again [ask]').waitFor({ timeout: 10_000 });
      await reviews.first().waitFor({ timeout: 10_000 });
      const waiting = await reviews.count();
      await page.keyboard.press('i');
      await page.keyboard.press('e');
      await page.waitForFunction(
        (n) => document.querySelectorAll('[data-testid="panel-inbox"] [data-testid="inbox-review"]').length === n - 1,
        waiting,
      );
      await page.screenshot({ path: join(root, 'test-results/inbox.png') });
      // Research this: a side session looks into the review, its answer shows on the card, and
      // only a click sends it back to the session.
      await page.getByLabel('Message').fill('plain');
      await page.getByLabel('Message').press('Control+Enter');
      await page.getByTestId('final-answer').getByText('You said: plain').waitFor({ timeout: 10_000 });
      const mine = reviews.filter({ hasText: /Session \d/ });
      await mine.waitFor({ timeout: 10_000 });
      await mine.getByRole('button', { name: 'Research: Finished, ready for review' }).click();
      const note = mine.getByTestId('research');
      await note
        .getByText('Here is what', { exact: false })
        .or(note.getByText('You said:', { exact: false }))
        .first()
        .waitFor({
          timeout: 15_000,
        });
      await inbox.screenshot({ path: join(root, 'test-results/inbox-research.png') });
      // The research session reports on the card only: it raises no review of its own.
      assert.equal(await reviews.filter({ hasText: 'Research:' }).count(), 0);
      await page
        .getByRole('treeitem')
        .filter({ hasText: 'Research: Finished' })
        .getByText('research', { exact: true })
        .waitFor();
      await mine.getByRole('button', { name: 'Send to session' }).click();
      await page
        .getByTestId('final-answer')
        .getByText('You said: Here is what a side session found out:', { exact: false })
        .waitFor({ timeout: 10_000 });
      // Quick idea capture: "n" opens it from anywhere, Ctrl+Enter saves, and it waits for review.
      await page.getByLabel('Message').blur();
      await page.keyboard.press('n');
      const ideaBox = page.getByLabel('New idea');
      await ideaBox.waitFor();
      await ideaBox.fill('Try a dark theme for the inbox');
      await ideaBox.press('Control+Enter');
      const dialog = page.getByRole('dialog', { name: 'Ideas' });
      await dialog.getByTestId('idea').filter({ hasText: 'Try a dark theme for the inbox' }).waitFor();
      assert.equal(await ideaBox.inputValue(), '');
      await ideaBox.fill('Group ideas by initiative');
      await dialog.getByRole('button', { name: 'Save idea' }).click();
      await dialog.getByRole('button', { name: 'Pick up: Try a dark theme for the inbox' }).click();
      await dialog.getByRole('button', { name: 'Show reviewed (1)' }).click();
      await dialog.getByText('picked up').waitFor();
      // Voice: record, stop, pick the tidied version, and it only fills the box until you save it.
      await dialog.getByRole('button', { name: 'Record voice' }).click();
      await dialog.getByRole('button', { name: 'Stop recording' }).click();
      const transcript = dialog.getByTestId('transcript');
      await transcript.getByText('So the idea is to add a dark theme for the inbox.').waitFor({ timeout: 10_000 });
      await transcript.getByText('um so the idea is to add a dark theme uh for the inbox').waitFor();
      // Claude's version only on request; it is picked once it arrives, and you can still go back.
      await transcript.getByRole('button', { name: 'Polish with Claude' }).click();
      await transcript
        .getByRole('button', { name: /^Polished by Claude/, pressed: true })
        .getByText('Polished: So the idea is to add a dark theme for the inbox.')
        .waitFor({ timeout: 10_000 });
      assert.equal(await transcript.getByRole('button', { name: 'Polish with Claude' }).count(), 0);
      await dialog.screenshot({ path: join(root, 'test-results/voice.png') });
      await transcript.getByRole('button', { name: /^Tidied/ }).click();
      await transcript.getByRole('button', { name: 'Use this' }).click();
      assert.equal(await ideaBox.inputValue(), 'So the idea is to add a dark theme for the inbox.');
      await dialog.getByRole('button', { name: 'Save idea' }).click();
      await dialog
        .getByTestId('idea')
        .filter({ hasText: 'So the idea is to add a dark theme for the inbox.' })
        .getByText('spoken', { exact: false })
        .waitFor();
      await dialog.screenshot({ path: join(root, 'test-results/ideas.png') });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'detached' });
      await page.getByRole('button', { name: 'Ideas (2)' }).waitFor();
      // Vocabulary: words voice input should spell your way.
      await page.getByRole('button', { name: 'Vocabulary' }).click();
      const vocabulary = page.getByRole('dialog', { name: 'Vocabulary' });
      await vocabulary.getByLabel('New word').fill('TanStack');
      await vocabulary.getByLabel('New word').press('Enter');
      await vocabulary.getByRole('button', { name: 'Remove TanStack' }).waitFor();
      await page.keyboard.press('Escape');
      await vocabulary.waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
      mkdirSync(join(root, 'test-results'), { recursive: true });
      await page.screenshot({ path: join(root, 'test-results/smoke.png') });
      assert.deepEqual(errors, []);

      // Prompt templates: a click inserts the text after what is typed, and nothing is sent.
      const message = page.getByLabel('Message');
      const composer = page.getByTestId('panel-composer');
      await message.fill('First this.');
      await composer.getByRole('button', { name: 'Wrap up' }).click();
      assert.match(await message.inputValue(), /^First this\.\nWrap up: make sure everything is committed/);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Message');
      // Add a template in the editor; it appears as a button straight away.
      await composer.getByRole('button', { name: 'Edit templates' }).click();
      const templates = page.getByRole('dialog', { name: 'Prompt templates' });
      await templates.getByLabel('Template label').fill('Plan');
      await templates.getByLabel('Template text').fill('Write a short plan before changing any code.');
      await templates.getByRole('button', { name: 'Add template' }).click();
      await templates.getByTestId('template').filter({ hasText: 'Plan' }).waitFor();
      await templates.screenshot({ path: join(root, 'test-results/templates.png') });
      await page.keyboard.press('Escape');
      await templates.waitFor({ state: 'detached' });
      await message.fill('');
      await composer.getByRole('button', { name: 'Plan', exact: true }).click();
      assert.equal(await message.inputValue(), 'Write a short plan before changing any code.');
      assert.deepEqual(errors, []);

      // Stop ends a running turn: the button shows only while a turn runs, and the turn ends as stopped.
      await page.getByLabel('Message').fill('stop me');
      await page.getByLabel('Message').press('Control+Enter');
      const stopButton = page.getByRole('button', { name: 'Stop' });
      await stopButton.click({ timeout: 10_000 });
      await page.getByText('Turn stopped before it finished.').waitFor({ timeout: 10_000 });
      await stopButton.waitFor({ state: 'detached', timeout: 10_000 });
      assert.deepEqual(errors, []);

      // Branch the API-made session: the branch opens under it with that conversation so far, then archive it.
      await loose.hover();
      await page.getByRole('button', { name: 'Branch smoke' }).click();
      const branchRow = page.getByRole('treeitem').filter({ hasText: 'smoke (branch)' });
      await branchRow.waitFor({ timeout: 10_000 });
      assert.equal(await branchRow.getAttribute('aria-level'), '3');
      assert.equal(await branchRow.getAttribute('aria-selected'), 'true');
      await page.getByTestId('final-answer').getByText('You said: hello').waitFor({ timeout: 10_000 });
      await page.screenshot({ path: join(root, 'test-results/branch.png') });
      await branchRow.hover();
      await page.getByRole('button', { name: 'Archive smoke (branch)' }).click();
      await branchRow.waitFor({ state: 'detached', timeout: 10_000 });
      assert.deepEqual(errors, []);

      // A terminal node runs a real shell in its folder: type a command and read the answer.
      await page.getByRole('button', { name: 'New terminal' }).click();
      const screen = page.getByTestId('terminal-screen');
      await screen.waitFor({ timeout: 10_000 });
      await page.getByRole('treeitem', { selected: true }).filter({ hasText: 'Terminal' }).waitFor();
      await screen.click();
      await page.keyboard.type('echo smoke-$((40+2))');
      await page.keyboard.press('Enter');
      await screen.getByText('smoke-42', { exact: false }).last().waitFor({ timeout: 10_000 });
      await page.screenshot({ path: join(root, 'test-results/terminal.png') });
      assert.deepEqual(errors, []);

      // The server switcher keeps other servers in this browser, across a reload.
      await page.getByRole('button', { name: 'Servers' }).click();
      await page.getByLabel('Server name').fill('Laptop');
      await page.getByLabel('Server address').fill('laptop.example:4317');
      await page.getByLabel('Server address').press('Enter');
      await page.getByTestId('server').filter({ hasText: 'http://laptop.example:4317' }).waitFor();
      await page.screenshot({ path: join(root, 'test-results/servers.png') });
      await page.reload();
      await page.getByRole('button', { name: 'Servers' }).click();
      await page.getByRole('button', { name: 'Remove Laptop' }).click();
      await page.getByText('No other servers yet.').waitFor();
      await page.keyboard.press('Escape');

      // The design system catalogue renders every entry without errors.
      await page.goto(`${base}/design-system.html`);
      await page.getByTestId('catalogue').waitFor();
      assert.ok((await page.locator('[data-testid^="entry-"]').count()) >= 13, 'catalogue entries missing');
      await page.screenshot({ path: join(root, 'test-results/design-system.png'), fullPage: true });
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
} finally {
  await stop(server.child);
}

await step('with a server token, the UI asks for it and then works', async () => {
  const token = 'smoke'.repeat(8);
  const guarded = startServer({ IW_SERVER_TOKEN: token });
  const guardedBase = await guarded.url;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    assert.equal((await fetch(`${guardedBase}/api/health`)).status, 401);
    const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(guardedBase);
    const field = page.getByLabel('Server token');
    await field.fill('wrong'.repeat(8));
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByText("That token didn't work").waitFor();
    await page.screenshot({ path: join(root, 'test-results/sign-in.png') });
    await field.fill(token);
    await page.getByRole('button', { name: 'Sign in' }).click();
    // The panels load over HTTP, and "Connected" means the WebSocket took the token too.
    await page.getByTestId('panel-tree').waitFor();
    await page.getByText('Connected').waitFor();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByLabel('Server token').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await stop(guarded.child);
  }
});

await step('refuses to start when ANTHROPIC_API_KEY is set in oauth mode', async () => {
  const refused = startServer({ ANTHROPIC_API_KEY: 'sk-smoke' });
  await assert.rejects(refused.url, /Refusing to start: ANTHROPIC_API_KEY/);
});

console.log('smoke passed');
