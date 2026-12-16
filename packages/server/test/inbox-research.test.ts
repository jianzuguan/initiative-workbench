import type { EngineEventBody, InboxItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { latestAnswer, researchPrompt, withoutResearchReview } from '../src/inbox/research.ts';
import type { InboxChange } from '../src/inbox/rules.ts';

const text = (t: string, fromSubagent = false): EngineEventBody => ({
  type: 'text',
  messageId: t,
  text: t,
  fromSubagent,
});
const user = (t: string): EngineEventBody => ({ type: 'user_message', text: t });
const final = (result: 'success' | 'error' | 'interrupted' = 'success'): EngineEventBody => ({ type: 'final', result });

describe('latestAnswer', () => {
  it('is the last top-level text of the latest clean turn', () => {
    expect(latestAnswer([user('a'), text('one'), text('two'), text('sub', true), final()])).toBe('two');
    expect(latestAnswer([user('a'), text('one'), final(), user('b'), text('three'), final()])).toBe('three');
  });

  it('keeps the earlier answer while a turn runs, fails or is interrupted', () => {
    const done = [user('a'), text('one'), final()];
    expect(latestAnswer([...done, user('b'), text('half')])).toBe('one');
    expect(latestAnswer([...done, user('b'), text('bad'), final('error')])).toBe('one');
    expect(latestAnswer([...done, user('b'), text('cut'), final('interrupted')])).toBe('one');
  });

  it('is null before any clean turn with text', () => {
    expect(latestAnswer([])).toBeNull();
    expect(latestAnswer([user('a'), final()])).toBeNull();
    // Text from before the message doesn't count for the turn after it.
    expect(latestAnswer([text('old'), user('a'), final()])).toBeNull();
  });
});

const item = (payload: InboxItem['payload']): InboxItem => ({
  id: 'i',
  sessionId: 's',
  type: payload.type,
  summary: 'x',
  payload,
  state: 'open',
  snoozedUntil: null,
  createdAt: 't',
  research: null,
});

describe('researchPrompt', () => {
  const from = { title: 'Fix login', lastAnswer: null };

  it('names the waiting session and asks to only look, not change', () => {
    const prompt = researchPrompt(item({ type: 'review' }), from);
    expect(prompt).toContain('Another session, "Fix login", is waiting on it.');
    expect(prompt).toContain('do not change any files');
    expect(prompt).toContain('waiting for review');
    expect(prompt).not.toContain('latest answer');
  });

  it('lists the questions and their options', () => {
    const prompt = researchPrompt(
      item({
        type: 'question',
        requestId: 'q',
        questions: [
          { question: 'Which DB?', options: ['SQLite', 'Postgres'] },
          { question: 'Name?', options: [] },
        ],
      }),
      from,
    );
    expect(prompt).toContain('- Which DB? (options: SQLite, Postgres)\n- Name?\n');
    expect(prompt).toContain('best answer');
  });

  it('shows the tool, its input and reason for a permission request', () => {
    const prompt = researchPrompt(
      item({
        type: 'permission',
        requestId: 'p',
        toolName: 'Bash',
        input: { command: 'rm -rf build' },
        reason: 'clean',
      }),
      from,
    );
    expect(prompt).toContain('use Bash with:\n{\n  "command": "rm -rf build"\n}');
    expect(prompt).toContain('Its reason: clean');
    expect(prompt).toContain('safe to allow');
    expect(
      researchPrompt(item({ type: 'permission', requestId: 'p', toolName: 'Bash', input: {} }), from),
    ).not.toContain('reason');
  });

  it('gives the error and the session’s latest answer', () => {
    const prompt = researchPrompt(item({ type: 'error', code: 'rate_limit', message: 'Slow down' }), {
      title: 't',
      lastAnswer: 'I tried twice',
    });
    expect(prompt).toContain('It hit an error (rate_limit): Slow down');
    expect(prompt).toContain('Its latest answer was:\nI tried twice');
  });
});

describe('withoutResearchReview', () => {
  const review: InboxChange = {
    op: 'open',
    dedupeKey: 'r',
    type: 'review',
    summary: 's',
    payload: { type: 'review' },
    eventSeq: 1,
  };
  const error: InboxChange = { ...review, type: 'error', payload: { type: 'error', code: 'c', message: 'm' } };
  const close: InboxChange = { op: 'close', dedupeKey: 'r', resolution: 'done' };

  it('drops only a research session’s own review items', () => {
    expect(withoutResearchReview([review, error, close], true)).toEqual([error, close]);
    expect(withoutResearchReview([review, error, close], false)).toEqual([review, error, close]);
  });
});
