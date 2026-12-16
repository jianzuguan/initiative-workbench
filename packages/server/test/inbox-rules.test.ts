import type { EngineEventBody, StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { describeInput, inboxChanges } from '../src/inbox/rules.ts';

const at = (body: EngineEventBody, seq = 7): StoredEvent => ({ sessionId: 's', seq, createdAt: 't', body });

describe('inboxChanges', () => {
  it('opens a question, summarised by its first question', () => {
    const questions = [
      { question: 'Which DB?', options: ['SQLite', 'Postgres'] },
      { question: 'Which ORM?', options: [] },
    ];
    expect(inboxChanges(at({ type: 'question', requestId: 'r1', questions }))).toEqual([
      {
        op: 'open',
        dedupeKey: 'question:s:r1',
        type: 'question',
        summary: 'Which DB? (+1 more)',
        payload: { type: 'question', requestId: 'r1', questions },
        eventSeq: 7,
      },
    ]);
    expect(
      inboxChanges(at({ type: 'question', requestId: 'r2', questions: [questions[0] as never] }))[0],
    ).toMatchObject({
      summary: 'Which DB?',
    });
    expect(inboxChanges(at({ type: 'question', requestId: 'r3', questions: [] }))[0]).toMatchObject({
      summary: 'Claude has a question',
    });
  });

  it('opens a permission request, saying what the tool wants to do', () => {
    const body: EngineEventBody = {
      type: 'permission',
      requestId: 'p',
      toolName: 'Bash',
      input: { command: 'rm -rf build' },
      reason: 'cleanup',
    };
    expect(inboxChanges(at(body))).toEqual([
      {
        op: 'open',
        dedupeKey: 'permission:s:p',
        type: 'permission',
        summary: 'Bash: rm -rf build',
        payload: {
          type: 'permission',
          requestId: 'p',
          toolName: 'Bash',
          input: { command: 'rm -rf build' },
          reason: 'cleanup',
        },
        eventSeq: 7,
      },
    ]);
    const plain = inboxChanges(
      at({ type: 'permission', requestId: 'q', toolName: 'Edit', input: { file_path: '/a.ts' } }),
    );
    expect(plain[0]).toMatchObject({
      summary: 'Edit: /a.ts',
      payload: { type: 'permission', requestId: 'q', toolName: 'Edit' },
    });
    expect(plain[0]?.op === 'open' && 'reason' in plain[0].payload).toBe(false);
  });

  it('closes a cancelled request, whichever kind it was', () => {
    const cancelled = at({ type: 'meta', kind: 'request_cancelled', data: { requestId: 'r', reason: 'x' } });
    expect(inboxChanges(cancelled)).toEqual([
      { op: 'close', dedupeKey: 'question:s:r', resolution: 'cancelled' },
      { op: 'close', dedupeKey: 'permission:s:r', resolution: 'cancelled' },
    ]);
    for (const meta of [
      { kind: 'something_else', data: { requestId: 'r' } },
      { kind: 'request_cancelled', data: null },
      { kind: 'request_cancelled', data: 'r' },
      { kind: 'request_cancelled', data: { requestId: 5 } },
    ]) {
      expect(inboxChanges(at({ type: 'meta', ...meta }))).toEqual([]);
    }
  });

  it('opens an item for each error', () => {
    expect(inboxChanges(at({ type: 'error', code: 'rate_limit', message: 'Slow down', retryable: true }, 9))).toEqual([
      {
        op: 'open',
        dedupeKey: 'error:s:9',
        type: 'error',
        summary: 'Slow down',
        payload: { type: 'error', code: 'rate_limit', message: 'Slow down' },
        eventSeq: 9,
      },
    ]);
  });

  it('asks for a review after a clean turn, one per session, until the next message', () => {
    expect(inboxChanges(at({ type: 'final', result: 'success' }))).toEqual([
      {
        op: 'open',
        dedupeKey: 'review:s',
        type: 'review',
        summary: 'Finished, ready for review',
        payload: { type: 'review' },
        eventSeq: 7,
      },
    ]);
    expect(inboxChanges(at({ type: 'final', result: 'error' }))).toEqual([]);
    expect(inboxChanges(at({ type: 'final', result: 'interrupted' }))).toEqual([]);
    expect(inboxChanges(at({ type: 'user_message', text: 'more' }))).toEqual([
      { op: 'close', dedupeKey: 'review:s', resolution: 'done' },
    ]);
  });

  it('expires open requests when the process stops, and ignores everything else', () => {
    expect(inboxChanges(at({ type: 'status', status: 'stopped' }))).toEqual([{ op: 'expireRequests' }]);
    for (const status of ['idle', 'running', 'requires_action', 'starting'] as const) {
      expect(inboxChanges(at({ type: 'status', status }))).toEqual([]);
    }
    expect(inboxChanges(at({ type: 'text', messageId: 'm', text: 'hi', fromSubagent: false }))).toEqual([]);
  });
});

describe('describeInput', () => {
  it('prefers a command, file, path, URL or pattern, else shows the JSON, cut to 120 characters', () => {
    expect(describeInput({ command: 'ls', file_path: '/x' })).toBe('ls');
    expect(describeInput({ file_path: '/x' })).toBe('/x');
    expect(describeInput({ path: 'src' })).toBe('src');
    expect(describeInput({ url: 'https://a' })).toBe('https://a');
    expect(describeInput({ pattern: '*.ts' })).toBe('*.ts');
    expect(describeInput({ command: '', other: 1 })).toBe('{"command":"","other":1}');
    expect(describeInput({ command: 3 })).toBe('{"command":3}');
    expect(describeInput(null)).toBe('null');
    expect(describeInput(undefined)).toBe('');
    const long = describeInput({ command: 'x'.repeat(200) });
    expect([long.length, long.endsWith('…')]).toEqual([120, true]);
    expect(describeInput({ command: 'y'.repeat(120) })).toBe('y'.repeat(120));
  });
});
