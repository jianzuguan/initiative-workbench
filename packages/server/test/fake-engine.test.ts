import type { EngineEventBody } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { createFakeEngine } from '../src/engines/fake.ts';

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

  it('types its answer word by word before sending the finished text', async () => {
    const { bodies, drafts } = await run();
    expect(drafts).toEqual(['You', 'You said:', 'You said: hello', 'You said: hello there']);
    expect(bodies.filter((b) => b.type === 'text').at(-1)).toMatchObject({ text: 'You said: hello there' });
    expect(bodies.slice(-2)).toEqual([
      { type: 'final', result: 'success', durationMs: 0 },
      { type: 'status', status: 'idle' },
    ]);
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
