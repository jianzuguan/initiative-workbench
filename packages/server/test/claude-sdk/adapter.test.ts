import type { Options, PermissionResult, Query, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it, vi } from 'vitest';
import { createClaudeSdkEngine, type QueryFn } from '../../src/engines/claude-sdk/adapter.ts';
import type { EngineBatch, SessionSpec } from '../../src/engines/types.ts';

/**
 * A stand-in for the SDK's query(): records the options and prompts it was given, and yields
 * whatever messages the test pushes. No process, no network, no credentials.
 */
function fakeQuery() {
  let options: Options | undefined;
  const prompts: SDKUserMessage[] = [];
  const outbox: SDKMessage[] = [];
  let wake: (() => void) | undefined;
  let closed = false;
  const calls = {
    interrupt: vi.fn(async () => {}),
    setPermissionMode: vi.fn(async () => {}),
    close: vi.fn(),
    // Like an older Claude Code that doesn't answer the request, unless a test says otherwise.
    getContextUsage: vi.fn(async (_opts?: { detail?: string }): Promise<unknown> => {
      throw new Error('unsupported');
    }),
  };

  const query = ((args: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => {
    options = args.options;
    (async () => {
      for await (const message of args.prompt) prompts.push(message);
    })();
    async function* messages() {
      while (!closed) {
        while (outbox.length) yield outbox.shift() as SDKMessage;
        if (closed) return;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    }
    return Object.assign(messages(), {
      interrupt: calls.interrupt,
      setPermissionMode: calls.setPermissionMode,
      getContextUsage: calls.getContextUsage,
      close: () => {
        calls.close();
        closed = true;
        wake?.();
      },
    }) as unknown as Query;
  }) as unknown as QueryFn;

  return {
    query,
    calls,
    prompts,
    get options() {
      if (!options) throw new Error('query() was not called');
      return options;
    },
    emit(message: unknown) {
      outbox.push(message as SDKMessage);
      wake?.();
    },
    /** The process exits: the message stream ends. */
    close() {
      closed = true;
      wake?.();
    },
  };
}

const spec: SessionSpec = {
  sessionId: 'sess-1',
  cwd: '/work',
  additionalDirectories: ['/extra'],
  permissionMode: 'default',
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const signal = () => new AbortController().signal;

async function start(overrides: Partial<SessionSpec> = {}, env: NodeJS.ProcessEnv = {}) {
  const fake = fakeQuery();
  const batches: EngineBatch[] = [];
  const engine = createClaudeSdkEngine({ env, authMode: 'oauth', query: fake.query });
  const drafts: string[] = [];
  const session = await engine.start(
    { ...spec, ...overrides },
    (batch) => batches.push(batch),
    (text) => drafts.push(text),
  );
  const bodies = () => batches.flatMap((batch) => batch.bodies);
  return { fake, batches, bodies, drafts, session };
}

const success = {
  type: 'result',
  subtype: 'success',
  result: 'done',
  duration_ms: 1,
  total_cost_usd: 0,
  uuid: 'r',
  session_id: 's',
};

describe('claude-sdk adapter: context window', () => {
  it('reports how full the context window is after each turn, from the summary (no API calls)', async () => {
    const { fake, bodies, session } = await start();
    fake.calls.getContextUsage.mockResolvedValue({
      totalTokens: 45_000,
      maxTokens: 167_000,
      rawMaxTokens: 200_000,
      percentage: 23,
    });
    await session.send('hi');
    fake.emit(success);
    await tick();
    await tick();
    expect(fake.calls.getContextUsage).toHaveBeenCalledWith({ detail: 'summary' });
    const context = bodies().filter((body) => body.type === 'context');
    expect(context).toEqual([{ type: 'context', usedTokens: 45_000, maxTokens: 200_000 }]);
    // It comes after the turn's result.
    const types = bodies().map((body) => body.type);
    expect(types.indexOf('context')).toBeGreaterThan(types.indexOf('final'));
    await session.stop();
  });

  it('asks only after a result, and reports nothing when Claude Code cannot answer', async () => {
    const { fake, bodies, session } = await start();
    await session.send('hi');
    fake.emit({
      type: 'assistant',
      message: { id: 'm', content: [{ type: 'text', text: 'hello' }] },
      parent_tool_use_id: null,
      uuid: 'a',
      session_id: 's',
    });
    await tick();
    expect(fake.calls.getContextUsage).not.toHaveBeenCalled();
    fake.emit(success);
    await tick();
    await tick();
    expect(fake.calls.getContextUsage).toHaveBeenCalledOnce();
    expect(bodies().some((body) => body.type === 'context')).toBe(false);
    await session.stop();
  });

  it('drops an answer that arrives after the session ended', async () => {
    const { fake, bodies, session } = await start();
    let answer: (value: unknown) => void = () => {};
    fake.calls.getContextUsage.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await session.send('hi');
    fake.emit(success);
    await tick();
    await session.stop();
    answer({ totalTokens: 1, maxTokens: 2, rawMaxTokens: 2, percentage: 50 });
    await tick();
    expect(bodies().some((body) => body.type === 'context')).toBe(false);
  });
});

describe('claude-sdk adapter', () => {
  it('forks a conversation with the SDK without starting a process', async () => {
    const calls: unknown[][] = [];
    const engine = createClaudeSdkEngine({
      env: {},
      authMode: 'oauth',
      query: () => {
        throw new Error('no process should start');
      },
      forkSession: async (...args) => {
        calls.push(args);
        return { sessionId: 'forked' };
      },
    });
    expect(await engine.fork('orig')).toBe('forked');
    expect(await engine.fork('orig', { upToMessageId: 'm1', title: 'Try B' })).toBe('forked');
    expect(calls).toEqual([
      ['orig', undefined],
      ['orig', { upToMessageId: 'm1', title: 'Try B' }],
    ]);
  });

  it('forks with the sessions’ config dir, one fork at a time, and restores the env after', async () => {
    const before = process.env.CLAUDE_CONFIG_DIR;
    process.env.CLAUDE_CONFIG_DIR = '/process';
    const seen: (string | undefined)[] = [];
    let active = 0;
    const engine = createClaudeSdkEngine({
      env: { CLAUDE_CONFIG_DIR: '/from-env-file' },
      authMode: 'oauth',
      forkSession: async (id) => {
        active += 1;
        seen.push(`${process.env.CLAUDE_CONFIG_DIR} ${active}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        if (id === 'bad') throw new Error('missing');
        return { sessionId: `${id}-copy` };
      },
    });
    const results = await Promise.allSettled([engine.fork('a'), engine.fork('bad'), engine.fork('c')]);
    expect(results.map((r) => (r.status === 'fulfilled' ? r.value : (r.reason as Error).message))).toEqual([
      'a-copy',
      'missing',
      'c-copy',
    ]);
    expect(seen).toEqual(['/from-env-file 1', '/from-env-file 1', '/from-env-file 1']);
    expect(process.env.CLAUDE_CONFIG_DIR).toBe('/process');
    const unset = createClaudeSdkEngine({
      env: {},
      authMode: 'oauth',
      forkSession: async () => ({ sessionId: String(process.env.CLAUDE_CONFIG_DIR) }),
    });
    expect(await unset.fork('x')).toBe('undefined');
    expect(process.env.CLAUDE_CONFIG_DIR).toBe('/process');
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
  });

  it('starts a new session with our session id and the agreed options', async () => {
    const { fake, session } = await start({}, { CLAUDE_CODE_OAUTH_TOKEN: 'tok', ANTHROPIC_API_KEY: 'sk-x' });
    expect(session.engineSessionId).toBe('sess-1');
    expect(fake.options).toMatchObject({
      cwd: '/work',
      additionalDirectories: ['/extra'],
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      includePartialMessages: true,
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      sessionId: 'sess-1',
    });
    expect(fake.options.resume).toBeUndefined();
    expect(fake.options.env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: 'tok' });
    await session.stop();
  });

  it('resumes an existing engine session', async () => {
    const { fake, session } = await start({ resume: { engineSessionId: 'engine-9' } });
    expect(session.engineSessionId).toBe('engine-9');
    expect(fake.options.resume).toBe('engine-9');
    expect(fake.options.sessionId).toBeUndefined();
    expect(fake.options.forkSession).toBeUndefined();
    await session.stop();
  });

  it('forks into a new session id, optionally at a message', async () => {
    const { fake, session } = await start({ resume: { engineSessionId: 'engine-9', fork: { upToMessageId: 'm-5' } } });
    expect(session.engineSessionId).toBe('sess-1');
    expect(fake.options).toMatchObject({
      resume: 'engine-9',
      forkSession: true,
      sessionId: 'sess-1',
      resumeSessionAt: 'm-5',
    });
    await session.stop();
  });

  it('sends user messages into the prompt stream and normalizes what comes back', async () => {
    const { fake, bodies, batches, session } = await start();
    await session.send('hello');
    await tick();
    expect(fake.prompts).toEqual([
      { type: 'user', message: { role: 'user', content: 'hello' }, parent_tool_use_id: null },
    ]);
    const message = { type: 'system', subtype: 'session_state_changed', state: 'running', uuid: 'u', session_id: 's' };
    fake.emit(message);
    await tick();
    expect(batches.at(-1)).toEqual({ raw: message, bodies: [{ type: 'status', status: 'running' }] });
    expect(bodies()[0]).toEqual({ type: 'status', status: 'running' });
    await session.stop();
  });

  it('turns a tool permission into an event and waits for the answer', async () => {
    const { fake, bodies, session } = await start();
    const suggestions = [
      { type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'session' },
    ];
    const decision = fake.options.canUseTool?.('Bash', { command: 'rm -rf build' }, {
      signal: signal(),
      suggestions,
      decisionReason: 'Not in allow list',
      toolUseID: 't1',
    } as never) as Promise<PermissionResult>;
    const event = bodies().find((body) => body.type === 'permission');
    expect(event).toMatchObject({ toolName: 'Bash', input: { command: 'rm -rf build' }, reason: 'Not in allow list' });
    expect(bodies()).toContainEqual({ type: 'status', status: 'requires_action' });

    let settled = false;
    decision.then(() => {
      settled = true;
    });
    await tick();
    expect(settled).toBe(false);

    if (event?.type !== 'permission') throw new Error('no permission event');
    await session.answer(event.requestId, { kind: 'permission', decision: 'allow', remember: true });
    expect(await decision).toEqual({
      behavior: 'allow',
      updatedInput: { command: 'rm -rf build' },
      updatedPermissions: suggestions,
    });
    await expect(session.answer(event.requestId, { kind: 'permission', decision: 'allow' })).rejects.toThrow();
    await session.stop();
  });

  it('denies with the user message', async () => {
    const { fake, bodies, session } = await start();
    const decision = fake.options.canUseTool?.('Write', { file_path: '/x' }, { signal: signal() } as never);
    const event = bodies().find((body) => body.type === 'permission');
    if (event?.type !== 'permission') throw new Error('no permission event');
    await session.answer(event.requestId, { kind: 'permission', decision: 'deny', message: 'Not that file' });
    expect(await decision).toEqual({ behavior: 'deny', message: 'Not that file' });
    await session.stop();
  });

  it('answers AskUserQuestion by allowing it with the answers added to its input', async () => {
    const { fake, bodies, session } = await start();
    const input = {
      questions: [
        {
          question: 'Which database?',
          header: 'DB',
          multiSelect: false,
          options: [
            { label: 'SQLite', description: 'File' },
            { label: 'Postgres', description: 'Server' },
          ],
        },
      ],
    };
    const decision = fake.options.canUseTool?.('AskUserQuestion', input, { signal: signal() } as never);
    const event = bodies().find((body) => body.type === 'question');
    expect(event).toMatchObject({ questions: [{ question: 'Which database?', options: ['SQLite', 'Postgres'] }] });
    if (event?.type !== 'question') throw new Error('no question event');
    await expect(session.answer(event.requestId, { kind: 'permission', decision: 'allow' })).rejects.toThrow();
    await session.answer(event.requestId, { kind: 'question', answers: { 'Which database?': 'SQLite' } });
    expect(await decision).toEqual({
      behavior: 'allow',
      updatedInput: { ...input, answers: { 'Which database?': 'SQLite' } },
    });
    await session.stop();
  });

  it('interrupts the query, denies open requests and reports the turn as interrupted', async () => {
    const { fake, bodies, session } = await start();
    await session.send('run it');
    const decision = fake.options.canUseTool?.('Bash', { command: 'sleep 99' }, { signal: signal() } as never);
    await session.interrupt();
    expect(fake.calls.interrupt).toHaveBeenCalledOnce();
    expect(await decision).toMatchObject({ behavior: 'deny' });
    fake.emit({
      type: 'result',
      subtype: 'error_during_execution',
      duration_ms: 10,
      total_cost_usd: 0.01,
      errors: ['aborted'],
      uuid: 'r',
      session_id: 's',
    });
    await tick();
    expect(bodies()).toContainEqual({ type: 'final', result: 'interrupted', costUsd: 0.01, durationMs: 10 });
    expect(bodies().some((body) => body.type === 'error')).toBe(false);
    await session.stop();
  });

  it('ignores an interrupt while idle, so the next turn keeps its real result', async () => {
    const { fake, bodies, session } = await start();
    await session.interrupt();
    expect(fake.calls.interrupt).not.toHaveBeenCalled();
    await session.send('run tests');
    fake.emit({
      type: 'result',
      subtype: 'error_max_turns',
      duration_ms: 5,
      total_cost_usd: 0,
      errors: ['max turns'],
      uuid: 'r',
      session_id: 's',
    });
    await tick();
    expect(bodies().some((body) => body.type === 'final' && body.result === 'interrupted')).toBe(false);
    expect(bodies().some((body) => body.type === 'error')).toBe(true);
    await session.stop();
  });

  it('clears the interrupt flag when interrupt() throws', async () => {
    const { fake, bodies, session } = await start();
    await session.send('go');
    fake.calls.interrupt.mockRejectedValueOnce(new Error('transport closed'));
    await expect(session.interrupt()).rejects.toThrow('transport closed');
    fake.emit({
      type: 'result',
      subtype: 'success',
      result: 'done',
      duration_ms: 1,
      total_cost_usd: 0,
      uuid: 'r',
      session_id: 's',
    });
    await tick();
    expect(bodies()).toContainEqual(expect.objectContaining({ type: 'final', result: 'success' }));
    await session.stop();
  });

  it('keeps waiting for input until every open request is answered', async () => {
    const { fake, bodies, session } = await start();
    fake.options.canUseTool?.('Bash', { command: 'a' }, { signal: signal() } as never);
    fake.options.canUseTool?.('Bash', { command: 'b' }, { signal: signal() } as never);
    const [first, second] = bodies().flatMap((body) => (body.type === 'permission' ? [body.requestId] : []));
    await session.answer(first as string, { kind: 'permission', decision: 'allow' });
    expect(bodies().at(-1)).toEqual({ type: 'status', status: 'requires_action' });
    await session.answer(second as string, { kind: 'permission', decision: 'deny' });
    expect(bodies().at(-1)).toEqual({ type: 'status', status: 'running' });
    await session.stop();
  });

  it('reports a request Claude cancels, and refuses a late answer to it', async () => {
    const { fake, bodies, session } = await start();
    const controller = new AbortController();
    const decision = fake.options.canUseTool?.('Bash', { command: 'a' }, { signal: controller.signal } as never);
    const requestId = bodies().flatMap((body) => (body.type === 'permission' ? [body.requestId] : []))[0] as string;
    controller.abort();
    expect(await decision).toMatchObject({ behavior: 'deny' });
    expect(bodies()).toContainEqual({
      type: 'meta',
      kind: 'request_cancelled',
      data: { requestId, reason: 'Cancelled by Claude' },
    });
    expect(bodies().at(-1)).toEqual({ type: 'status', status: 'running' });
    await expect(session.answer(requestId, { kind: 'permission', decision: 'allow' })).rejects.toThrow(
      'No pending request',
    );
    await session.stop();
  });

  it('reports each request it denies on stop', async () => {
    const { fake, bodies, session } = await start();
    fake.options.canUseTool?.('Bash', { command: 'a' }, { signal: signal() } as never);
    await session.stop();
    expect(bodies()).toContainEqual(expect.objectContaining({ type: 'meta', kind: 'request_cancelled' }));
  });

  it('refuses to send once the Claude Code process has ended', async () => {
    const { fake, bodies, session } = await start();
    fake.close();
    await tick();
    expect(bodies().at(-1)).toEqual({ type: 'status', status: 'stopped' });
    await expect(session.send('hello?')).rejects.toThrow('ended');
  });

  it('forwards permission mode changes', async () => {
    const { fake, session } = await start();
    await session.setPermissionMode('acceptEdits');
    expect(fake.calls.setPermissionMode).toHaveBeenCalledWith('acceptEdits');
    await session.stop();
  });

  it('stops: ends input, closes the query, denies open requests and reports stopped', async () => {
    const { fake, bodies, session } = await start();
    const decision = fake.options.canUseTool?.('Bash', { command: 'ls' }, { signal: signal() } as never);
    await session.stop();
    expect(fake.calls.close).toHaveBeenCalledOnce();
    expect(await decision).toMatchObject({ behavior: 'deny' });
    expect(bodies().at(-1)).toEqual({ type: 'status', status: 'stopped' });
    await expect(session.send('more')).rejects.toThrow();
  });

  it('cancels a request when the SDK aborts it', async () => {
    const { fake, session } = await start();
    const controller = new AbortController();
    const decision = fake.options.canUseTool?.('Bash', { command: 'ls' }, { signal: controller.signal } as never);
    controller.abort();
    expect(await decision).toMatchObject({ behavior: 'deny' });
    await session.stop();
  });

  it('streams top-level text as a live draft without storing the stream events', async () => {
    const { fake, batches, drafts, session } = await start();
    await session.send('hi');
    const before = batches.length;
    const stream = (event: unknown, parent: string | null = null) =>
      fake.emit({ type: 'stream_event', event, parent_tool_use_id: parent, uuid: 'u', session_id: 's' });
    stream({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hel' } });
    stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'lo' } });
    stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'sub' } }, 'tool-1');
    stream({ type: 'message_stop' });
    await tick();
    expect(drafts).toEqual(['', 'Hel', 'Hello']);
    expect(batches).toHaveLength(before);
  });
});

describe('Claude SDK engine: one-off completions', () => {
  /** A query() that records its arguments and yields the given messages once. */
  function oneShot(messages: unknown[]) {
    const seen: { prompt: unknown; options: Options }[] = [];
    const query = ((args: { prompt: unknown; options: Options }) => {
      seen.push(args);
      return (async function* () {
        yield* messages;
      })();
    }) as unknown as QueryFn;
    return { query, seen };
  }
  const result = (more: Record<string, unknown>) => ({ type: 'result', subtype: 'success', is_error: false, ...more });

  it('asks once, with no tools, settings, thinking or saved session, and returns the answer', async () => {
    const fake = oneShot([{ type: 'system', subtype: 'init' }, result({ result: '  Add a dark theme.\n' })]);
    const engine = createClaudeSdkEngine({
      env: { CLAUDE_CODE_OAUTH_TOKEN: 'tok', ANTHROPIC_API_KEY: 'sk-x' },
      authMode: 'oauth',
      query: fake.query,
    });
    expect(await engine.complete({ system: 'Clean it up.', prompt: 'um add a dark theme', model: 'haiku' })).toBe(
      'Add a dark theme.',
    );
    expect(fake.seen).toHaveLength(1);
    expect(fake.seen[0]?.prompt).toBe('um add a dark theme');
    const { abortController, ...options } = fake.seen[0]?.options ?? {};
    expect(abortController).toBeInstanceOf(AbortController);
    expect(abortController?.signal.aborted).toBe(false);
    expect(options).toEqual({
      systemPrompt: 'Clean it up.',
      tools: [],
      maxTurns: 1,
      settingSources: [],
      persistSession: false,
      thinking: { type: 'disabled' },
      env: { CLAUDE_CODE_OAUTH_TOKEN: 'tok' },
      model: 'haiku',
    });
  });

  it('uses the default model when none is given, and keeps an API key in api-key mode', async () => {
    const fake = oneShot([result({ result: 'ok' })]);
    const engine = createClaudeSdkEngine({
      env: { ANTHROPIC_API_KEY: 'sk-x' },
      authMode: 'api-key',
      query: fake.query,
    });
    await engine.complete({ system: 's', prompt: 'p' });
    expect(fake.seen[0]?.options.model).toBeUndefined();
    expect('model' in (fake.seen[0]?.options ?? {})).toBe(false);
    expect(fake.seen[0]?.options.env).toEqual({ ANTHROPIC_API_KEY: 'sk-x' });
  });

  it('fails when Claude reports an error or ends without an answer', async () => {
    const failing = (messages: unknown[]) =>
      createClaudeSdkEngine({ env: {}, authMode: 'oauth', query: oneShot(messages).query }).complete({
        system: 's',
        prompt: 'p',
      });
    await expect(failing([result({ subtype: 'error_max_turns', is_error: true })])).rejects.toThrow(
      'Claude could not answer (error_max_turns)',
    );
    await expect(failing([result({ result: 'API Error: 529', is_error: true })])).rejects.toThrow(
      'Claude could not answer (success)',
    );
    await expect(failing([{ type: 'assistant' }])).rejects.toThrow('Claude ended without an answer');
    const broken = (() =>
      (async function* () {
        yield* [];
        throw new Error('spawn failed');
      })()) as unknown as QueryFn;
    await expect(
      createClaudeSdkEngine({ env: {}, authMode: 'oauth', query: broken }).complete({ system: 's', prompt: 'p' }),
    ).rejects.toThrow('spawn failed');
  });

  it('stops a call that takes too long', async () => {
    // Like the SDK: the query ends with an abort error once its controller is aborted.
    const stalled = ((args: { options: Options }) =>
      (async function* () {
        await new Promise((_, reject) =>
          args.options.abortController?.signal.addEventListener('abort', () => reject(new Error('aborted'))),
        );
        yield* [];
      })()) as unknown as QueryFn;
    const engine = createClaudeSdkEngine({ env: {}, authMode: 'oauth', query: stalled, completeTimeoutMs: 20 });
    await expect(engine.complete({ system: 's', prompt: 'p' })).rejects.toThrow('Claude took too long to answer');
    // A query that keeps yielding after the abort is cut off too, without waiting for its result.
    const chatty = ((args: { options: Options }) =>
      (async function* () {
        await new Promise((resolve) => args.options.abortController?.signal.addEventListener('abort', resolve));
        yield { type: 'assistant' };
        yield { type: 'result', subtype: 'success', is_error: false, result: 'late' };
      })()) as unknown as QueryFn;
    const late = createClaudeSdkEngine({ env: {}, authMode: 'oauth', query: chatty, completeTimeoutMs: 20 });
    await expect(late.complete({ system: 's', prompt: 'p' })).rejects.toThrow('Claude took too long to answer');
  });
});
