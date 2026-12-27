import type { SessionMessage } from '@anthropic-ai/claude-agent-sdk';
import { describe, expect, it } from 'vitest';
import { createClaudeSdkEngine } from '../../src/engines/claude-sdk/adapter.ts';
import { fromTranscript, promptText } from '../../src/engines/claude-sdk/normalize.ts';

const message = (type: SessionMessage['type'], uuid: string, content: unknown, parent: string | null = null) =>
  ({
    type,
    uuid,
    session_id: 'c',
    message: { content },
    parent_tool_use_id: parent,
    parent_agent_id: null,
  }) as SessionMessage;

describe('promptText', () => {
  it('keeps a typed prompt, as a string or as text blocks', () => {
    expect(promptText('fix the bug')).toBe('fix the bug');
    expect(
      promptText([
        { type: 'text', text: 'one' },
        { type: 'image', source: {} },
        { type: 'text', text: 'two' },
      ]),
    ).toBe('one\ntwo');
  });

  it('turns a slash command into what was typed, and drops command output and empty prompts', () => {
    expect(promptText('<command-name>/model</command-name>\n<command-message>model</command-message>')).toBe('/model');
    expect(promptText('<command-name>/review</command-name><command-args> 12 </command-args>')).toBe('/review 12');
    expect(promptText('<local-command-stdout>Set model</local-command-stdout>')).toBeUndefined();
    expect(promptText('<local-command-caveat>Caveat</local-command-caveat>')).toBeUndefined();
    expect(promptText('   ')).toBeUndefined();
    expect(promptText(undefined)).toBeUndefined();
    expect(promptText([{ type: 'text', text: '' }])).toBeUndefined();
  });
});

describe('fromTranscript', () => {
  it('maps prompts, answers, tool calls and their results, keeping every message’s id', () => {
    const entries = fromTranscript([
      message('user', 'u1', 'hello'),
      message('assistant', 'a1', [
        { type: 'thinking', thinking: 'hmm' },
        { type: 'text', text: 'Looking.' },
        { type: 'tool_use', id: 't1', name: 'Read', input: { path: 'x' } },
      ]),
      message('user', 'u2', [{ type: 'tool_result', tool_use_id: 't1', content: 'body', is_error: true }]),
      message('assistant', 'a2', [{ type: 'text', text: 'From a helper' }], 't1'),
      message('user', 'u3', '<local-command-stdout>x</local-command-stdout>'),
      message('assistant', 'a3', 'not blocks'),
      message('system', 's1', 'compacted'),
    ]);
    expect(entries).toEqual([
      { id: 'u1', bodies: [{ type: 'user_message', text: 'hello' }] },
      {
        id: 'a1',
        bodies: [
          { type: 'thinking', messageId: 'a1:0', text: 'hmm' },
          { type: 'text', messageId: 'a1:1', text: 'Looking.', fromSubagent: false },
          { type: 'tool_call', toolUseId: 't1', name: 'Read', input: { path: 'x' }, fromSubagent: false },
        ],
      },
      { id: 'u2', bodies: [{ type: 'tool_result', toolUseId: 't1', output: 'body', isError: true }] },
      { id: 'a2', bodies: [{ type: 'text', messageId: 'a2:0', text: 'From a helper', fromSubagent: true }] },
      { id: 'u3', bodies: [] },
      { id: 'a3', bodies: [] },
    ]);
  });

  it('copes with a message that has no content', () => {
    const empty = { ...message('user', 'u', ''), message: null } as SessionMessage;
    expect(fromTranscript([empty])).toEqual([{ id: 'u', bodies: [] }]);
  });
});

describe('claude-sdk in a terminal', () => {
  it('reads a conversation from its folder with the sessions’ config dir', async () => {
    const calls: unknown[] = [];
    const engine = createClaudeSdkEngine({
      env: { CLAUDE_CONFIG_DIR: '/cfg' },
      authMode: 'oauth',
      getSessionMessages: async (id, options) => {
        calls.push([id, options, process.env.CLAUDE_CONFIG_DIR]);
        return [message('user', 'u1', 'hi')];
      },
    });
    expect(await engine.history({ id: 'c1', cwd: '/work' })).toEqual([
      { id: 'u1', bodies: [{ type: 'user_message', text: 'hi' }] },
    ]);
    expect(calls).toEqual([['c1', { dir: '/work' }, '/cfg']]);
  });

  it('names the claude to run in a terminal, and resumes a conversation that exists, else starts it under its id', async () => {
    let saved: SessionMessage[] = [];
    const options = { env: {}, getSessionMessages: async () => saved, binary: () => '/sdk/claude' };
    const engine = createClaudeSdkEngine({ ...options, authMode: 'oauth' });
    // In oauth mode a stray API key would win over the subscription, as for the sessions.
    expect(engine.cli).toEqual({
      installed: 'claude',
      file: '/sdk/claude',
      args: [],
      unsetEnv: ['ANTHROPIC_API_KEY'],
    });
    expect(createClaudeSdkEngine({ ...options, authMode: 'api-key' }).cli.unsetEnv).toEqual([]);
    expect(await engine.cliArgs({ id: 'c1', cwd: '/work' })).toEqual(['--session-id', 'c1']);
    saved = [message('user', 'u1', 'hi')];
    expect(await engine.cliArgs({ id: 'c1', cwd: '/work' })).toEqual(['--resume', 'c1']);
  });
});
