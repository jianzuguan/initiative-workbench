import type { EngineEventBody } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { createFakeEngine, DRAFT_STEPS } from '../src/engines/fake.ts';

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
    expect(bodies.slice(-2)).toEqual([
      { type: 'final', result: 'success', durationMs: 0 },
      { type: 'status', status: 'idle' },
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
    expect(bodies.at(-2)).toEqual({ type: 'final', result: 'success', durationMs: 0 });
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
    expect(bodies.at(-2)).toMatchObject({ type: 'final', result: 'success' });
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
