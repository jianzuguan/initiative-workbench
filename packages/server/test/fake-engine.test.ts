import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { EngineEventBody } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { createFakeEngine, DRAFT_STEPS, FAKE_CONTEXT_PER_TURN } from '../src/engines/fake.ts';
import { transcriptFile } from '../src/engines/fake-cli.ts';
import type { SessionSpec } from '../src/engines/types.ts';

async function run(interruptAfterBodies?: number) {
  const bodies: EngineEventBody[] = [];
  const drafts: string[] = [];
  const session = await createFakeEngine().start(
    { sessionId: 's', cwd: '/', additionalDirectories: [], permissionMode: 'default' },
    (batch) => {
      bodies.push(...batch.bodies);
      if (bodies.length === interruptAfterBodies) void session.interrupt();
    },
    (text) => drafts.push(text),
  );
  await session.send('hello there');
  return { bodies, drafts, session };
}

describe('fake engine', () => {
  it('forks a conversation into a new id each time', async () => {
    const engine = createFakeEngine();
    expect(await engine.fork('fake-s')).toBe('fake-s-fork-1');
    expect(await engine.fork('fake-s')).toBe('fake-s-fork-2');
  });

  it('forks only at a message the conversation holds, as the SDK does; a fork’s copies are new ids', async () => {
    const engine = createFakeEngine();
    const spec: SessionSpec = { sessionId: 's', cwd: '/', additionalDirectories: [], permissionMode: 'default' };
    const session = await engine.start(spec, () => {});
    await session.send('one');
    await session.send('two');
    expect(await engine.fork('fake-s', { upToMessageId: 'm1b' })).toBe('fake-s-fork-1-at-m1b');
    await expect(engine.fork('fake-s', { upToMessageId: 'm9b' })).rejects.toThrow(
      'Message m9b not found in session fake-s',
    );
    // The fork's own copy of m1b has another id, so forking the fork there fails.
    await expect(engine.fork('fake-s-fork-1-at-m1b', { upToMessageId: 'm1b' })).rejects.toThrow(
      'Message m1b not found in session fake-s-fork-1-at-m1b',
    );
    // A conversation this engine never ran is taken on trust.
    expect(await engine.fork('elsewhere', { upToMessageId: 'x' })).toBe('elsewhere-fork-2-at-x');
    // Message ids run on across conversations, so each belongs to one.
    const other = await engine.start({ ...spec, sessionId: 't' }, () => {});
    await other.send('three');
    expect(await engine.fork('fake-t', { upToMessageId: 'm3b' })).toBe('fake-t-fork-3-at-m3b');
    await expect(engine.fork('fake-t', { upToMessageId: 'm1b' })).rejects.toThrow('not found');
  });

  it('answers a one-off request by marking the prompt, without spending anything', async () => {
    const engine = createFakeEngine();
    expect(await engine.complete({ system: 'Clean it up.', prompt: 'add a test' })).toBe('Polished: add a test');
    expect(await engine.complete({ system: 's', prompt: '<transcript>\n add a test \n</transcript>' })).toBe(
      'Polished: add a test',
    );
  });

  it('types its answer word by word before sending the finished text', async () => {
    const { bodies, drafts } = await run();
    expect(drafts).toEqual(['You', 'You said:', 'You said: hello', 'You said: hello there']);
    expect(bodies.filter((b) => b.type === 'text').at(-1)).toMatchObject({ text: 'You said: hello there' });
    expect(bodies.slice(-3)).toEqual([
      { type: 'final', result: 'success', durationMs: 0 },
      { type: 'status', status: 'idle' },
      // How full the context window is, as Claude Code reports after a turn.
      { type: 'context', usedTokens: FAKE_CONTEXT_PER_TURN, maxTokens: 200_000 },
    ]);
  });

  it('types a long answer in a few steps, ending with all of it', async () => {
    const text = Array.from({ length: 20 }, (_, i) => `w${i}`).join(' ');
    const drafts: string[] = [];
    const session = await createFakeEngine().start(
      { sessionId: 's', cwd: '/', additionalDirectories: [], permissionMode: 'default' },
      () => {},
      (draft) => drafts.push(draft),
    );
    await session.send(text);
    expect(drafts).toHaveLength(DRAFT_STEPS);
    expect(drafts[0]).toBe('You said: w0 w1');
    expect(drafts.at(-1)).toBe(`You said: ${text}`);
  });

  it('ends an interrupted turn at the next step', async () => {
    // init status, then running: interrupt as soon as the turn starts.
    const { bodies, drafts } = await run(2);
    expect(drafts).toEqual([]);
    expect(bodies.slice(-2)).toEqual([
      { type: 'final', result: 'interrupted', durationMs: 0 },
      { type: 'status', status: 'idle' },
    ]);
    expect(bodies.some((b) => b.type === 'tool_call')).toBe(false);
  });

  it('starts the next turn fresh after an interrupt', async () => {
    const { bodies, session } = await run(2);
    await session.send('again');
    expect(bodies.at(-3)).toEqual({ type: 'final', result: 'success', durationMs: 0 });
    // The window fills with each finished turn; an interrupted one reports nothing.
    expect(bodies.filter((b) => b.type === 'context')).toEqual([
      { type: 'context', usedTokens: 2 * FAKE_CONTEXT_PER_TURN, maxTokens: 200_000 },
    ]);
  });
});

describe('fake engine permission requests', () => {
  async function asking(
    respond: (session: Awaited<ReturnType<ReturnType<typeof createFakeEngine>['start']>>) => Promise<void>,
  ) {
    const bodies: EngineEventBody[] = [];
    let asked: () => void = () => {};
    const waiting = new Promise<void>((resolve) => (asked = resolve));
    const session = await createFakeEngine().start(
      { sessionId: 's', cwd: '/', additionalDirectories: [], permissionMode: 'default' },
      (batch) => {
        bodies.push(...batch.bodies);
        if (batch.bodies.some((b) => b.type === 'permission')) asked();
      },
    );
    const turn = session.send('echo [ask]');
    await waiting;
    await respond(session);
    await turn;
    return bodies;
  }

  it('waits for permission, then runs the tool when allowed', async () => {
    const bodies = await asking((s) => s.answer('ask-1', { kind: 'permission', decision: 'allow' }));
    expect(bodies).toContainEqual({
      type: 'permission',
      requestId: 'ask-1',
      toolName: 'Echo',
      input: { text: 'echo [ask]' },
    });
    expect(bodies).toContainEqual({
      type: 'text',
      messageId: 'm1b',
      text: 'You said: echo [ask]',
      fromSubagent: false,
    });
    expect(bodies.at(-3)).toMatchObject({ type: 'final', result: 'success' });
  });

  it('reports a denied tool call', async () => {
    const bodies = await asking((s) => s.answer('ask-1', { kind: 'permission', decision: 'deny' }));
    expect(bodies).toContainEqual({ type: 'tool_result', toolUseId: 'tool-1', output: 'Denied', isError: true });
    expect(bodies).toContainEqual({
      type: 'text',
      messageId: 'm1b',
      text: 'I was not allowed to echo that.',
      fromSubagent: false,
    });
  });

  it('refuses an answer to a request it is not waiting on, and cancels the request on interrupt', async () => {
    const bodies = await asking(async (s) => {
      await expect(s.answer('other', { kind: 'permission', decision: 'allow' })).rejects.toThrow(
        'No pending request other',
      );
      await s.interrupt();
    });
    expect(bodies).toContainEqual({
      type: 'meta',
      kind: 'request_cancelled',
      data: { requestId: 'ask-1', reason: 'Interrupted by user' },
    });
    expect(bodies.at(-2)).toMatchObject({ type: 'final', result: 'interrupted' });
  });
});

describe('fake engine command line (a chat’s terminal view)', () => {
  const folder = () => mkdtempSync(join(tmpdir(), 'iw-fake-cli-'));

  /** Runs the fake command line as the terminal view would, typing `lines`; resolves to what it printed. */
  async function type(engine: ReturnType<typeof createFakeEngine>, id: string, lines: string[]) {
    const command = await engine.cli({ id, cwd: '/' });
    const child = spawn(command.file, command.args, { env: command.env });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stdin.end(lines.map((line) => `${line}\n`).join(''));
    await new Promise((resolve) => child.on('close', resolve));
    return out;
  }

  it('saves each line typed and its answer, and history reads them back', async () => {
    const engine = createFakeEngine({ transcripts: folder() });
    expect(await engine.history({ id: 'c/1', cwd: '/' })).toEqual([]);
    const out = await type(engine, 'c/1', ['hello', '  ', 'again']);
    expect(out).toContain('Fake Claude Code, conversation c/1 (0 earlier messages)');
    expect(out).toContain('You said: hello');
    const entries = await engine.history({ id: 'c/1', cwd: '/' });
    expect(entries.map((e) => e.bodies)).toEqual([
      [{ type: 'user_message', text: 'hello' }],
      [{ type: 'text', messageId: `${entries[1]?.id}:0`, text: 'You said: hello', fromSubagent: false }],
      [{ type: 'user_message', text: 'again' }],
      [{ type: 'text', messageId: `${entries[3]?.id}:0`, text: 'You said: again', fromSubagent: false }],
    ]);
    expect(new Set(entries.map((e) => e.id)).size).toBe(4);
    // Starting it again resumes the same conversation.
    expect(await type(engine, 'c/1', [])).toContain('(4 earlier messages)');
  });

  it('keeps a conversation id from naming a file outside its folder', () => {
    expect(transcriptFile('/t', '../../etc/x')).toBe('/t/______etc_x.jsonl');
  });

  it('has no command line without a transcripts folder', async () => {
    const engine = createFakeEngine();
    expect(await engine.history({ id: 'c', cwd: '/' })).toEqual([]);
    await expect(engine.cli({ id: 'c', cwd: '/' })).rejects.toThrow('no transcripts folder');
  });

  it('keeps the id of a conversation it resumes', async () => {
    const spec: SessionSpec = { sessionId: 's', cwd: '/', additionalDirectories: [], permissionMode: 'default' };
    const engine = createFakeEngine();
    expect((await engine.start({ ...spec, resume: { engineSessionId: 's' } }, () => {})).engineSessionId).toBe('s');
    const fork = { ...spec, resume: { engineSessionId: 's', fork: {} } };
    expect((await engine.start(fork, () => {})).engineSessionId).toBe('fake-s');
  });

  it('prints its usage without a folder and id', async () => {
    const child = spawn(process.execPath, [join(import.meta.dirname, '../src/engines/fake-cli.ts')]);
    let err = '';
    child.stderr.on('data', (chunk) => {
      err += chunk;
    });
    expect(await new Promise((resolve) => child.on('close', resolve))).toBe(2);
    expect(err).toContain('usage: fake-cli.ts');
  });
});
