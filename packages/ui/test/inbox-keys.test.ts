import type { InboxItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { INBOX_KEYS, inboxCommand, keepSelection, moveSelection, neighbour } from '../src/inbox/keys.ts';
import { researchMessage } from '../src/inbox/research.ts';

const item = (payload: InboxItem['payload'], more: Partial<InboxItem> = {}): InboxItem => ({
  id: 'x',
  sessionId: 's',
  type: payload.type,
  summary: 'x',
  payload,
  state: 'open',
  snoozedUntil: null,
  research: null,
  createdAt: 't',
  ...more,
});
const permission = item({ type: 'permission', requestId: 'r', toolName: 'Bash', input: {} });
const question = (questions: { question: string; options: string[] }[]) =>
  item({
    type: 'question',
    requestId: 'r',
    questions,
  });
const review = item({ type: 'review' });
const press = (key: string, more: object = {}) => ({ key, ...more });

describe('inboxCommand', () => {
  it('moves with j / k and the arrow keys, even with nothing selected', () => {
    for (const key of ['j', 'ArrowDown']) expect(inboxCommand(press(key), undefined)).toEqual({ kind: 'move', by: 1 });
    for (const key of ['k', 'ArrowUp']) expect(inboxCommand(press(key), review)).toEqual({ kind: 'move', by: -1 });
    expect(inboxCommand(press('Enter'), undefined)).toBeUndefined();
  });

  it('leaves shortcuts with Ctrl, Cmd or Alt to the browser', () => {
    expect(inboxCommand(press('j', { ctrlKey: true }), review)).toBeUndefined();
    expect(inboxCommand(press('k', { metaKey: true }), review)).toBeUndefined();
    expect(inboxCommand(press('y', { altKey: true }), permission)).toBeUndefined();
  });

  it('opens the session with Enter or o, and snoozes an open item with s', () => {
    expect(inboxCommand(press('Enter'), review)).toEqual({ kind: 'open' });
    expect(inboxCommand(press('o'), permission)).toEqual({ kind: 'open' });
    expect(inboxCommand(press('s'), review)).toEqual({ kind: 'snooze' });
    expect(inboxCommand(press('s'), { ...review, state: 'snoozed' })).toBeUndefined();
  });

  it('answers a permission request with y or n, and leaves "always allow" to a click', () => {
    expect(inboxCommand(press('y'), permission)).toEqual({
      kind: 'answer',
      answer: { kind: 'permission', decision: 'allow' },
    });
    expect(inboxCommand(press('a'), permission)).toBeUndefined();
    expect(inboxCommand(press('n'), permission)).toEqual({
      kind: 'answer',
      answer: { kind: 'permission', decision: 'deny' },
    });
    expect(inboxCommand(press('e'), permission)).toBeUndefined();
    expect(inboxCommand(press('1'), permission)).toBeUndefined();
  });

  it('picks the nth option of a single question by its number', () => {
    const one = question([{ question: 'Which?', options: ['A', 'B'] }]);
    expect(inboxCommand(press('2'), one)).toEqual({
      kind: 'answer',
      answer: { kind: 'question', answers: { 'Which?': 'B' } },
    });
    expect(inboxCommand(press('1'), one)).toEqual({
      kind: 'answer',
      answer: { kind: 'question', answers: { 'Which?': 'A' } },
    });
    expect(inboxCommand(press('3'), one)).toBeUndefined();
    expect(inboxCommand(press('0'), one)).toBeUndefined();
    expect(inboxCommand(press('12'), one)).toBeUndefined();
    expect(inboxCommand(press('e'), one)).toBeUndefined();
    expect(inboxCommand(press('y'), one)).toBeUndefined();
  });

  it('leaves several questions, or a free-text one, to the card', () => {
    const two = question([
      { question: 'A?', options: ['1'] },
      { question: 'B?', options: ['2'] },
    ]);
    expect(inboxCommand(press('1'), two)).toBeUndefined();
    expect(inboxCommand(press('1'), question([{ question: 'Name?', options: [] }]))).toBeUndefined();
    expect(inboxCommand(press('1'), question([]))).toBeUndefined();
  });

  it('starts research with r, once', () => {
    expect(inboxCommand(press('r'), permission)).toEqual({ kind: 'research' });
    expect(inboxCommand(press('r'), review)).toEqual({ kind: 'research' });
    const research = (state: 'working' | 'answered' | 'stopped') => ({
      ...review,
      research: { sessionId: 'r', title: 't', state, answer: state === 'answered' ? 'a' : null },
    });
    expect(inboxCommand(press('r'), research('working'))).toBeUndefined();
    expect(inboxCommand(press('r'), research('answered'))).toBeUndefined();
    // A try that stopped without an answer can be made again.
    expect(inboxCommand(press('r'), research('stopped'))).toEqual({ kind: 'research' });
  });

  it('marks a review or an error done with e', () => {
    expect(inboxCommand(press('e'), review)).toEqual({ kind: 'done' });
    expect(inboxCommand(press('e'), item({ type: 'error', code: 'x', message: 'boom' }))).toEqual({ kind: 'done' });
    expect(inboxCommand(press('y'), review)).toBeUndefined();
  });

  it('documents every key it handles', () => {
    expect(INBOX_KEYS.map(([key]) => key)).toEqual(['j / k', 'Enter', 'y / n', '1–9', 'e', 's', 'r', 'i']);
  });
});

describe('moveSelection', () => {
  const ids = ['a', 'b', 'c'];
  it('steps through the list and stops at the ends', () => {
    expect(moveSelection(ids, 'a', 1)).toBe('b');
    expect(moveSelection(ids, 'b', -1)).toBe('a');
    expect(moveSelection(ids, 'c', 1)).toBe('c');
    expect(moveSelection(ids, 'a', -1)).toBe('a');
  });

  it('starts at the top when nothing (or something gone) is selected', () => {
    expect(moveSelection(ids, undefined, 1)).toBe('a');
    expect(moveSelection(ids, 'gone', -1)).toBe('a');
    expect(moveSelection([], undefined, 1)).toBeUndefined();
  });
});

describe('keepSelection', () => {
  it('keeps the same item while it is listed, and nothing when nothing was selected', () => {
    expect(keepSelection(['b', 'a'], ['a', 'b'], 'a')).toBe('a');
    expect(keepSelection(['a'], ['a'], undefined)).toBeUndefined();
  });

  it('moves on to the item after the one that went', () => {
    expect(keepSelection(['a', 'c', 'd'], ['a', 'b', 'c', 'd'], 'b')).toBe('c');
    // The next one went too: skip to the first that is still there.
    expect(keepSelection(['a', 'd'], ['a', 'b', 'c', 'd'], 'b')).toBe('d');
  });

  it('falls back to the last item when the one that went was last', () => {
    expect(keepSelection(['a', 'b', 'c'], ['a', 'b', 'c', 'd'], 'd')).toBe('c');
    expect(keepSelection([], ['a'], 'a')).toBeUndefined();
  });
});

describe('neighbour', () => {
  it('picks the next item, else the one before, else nothing', () => {
    expect(neighbour(['a', 'b', 'c'], 'b')).toBe('c');
    expect(neighbour(['a', 'b', 'c'], 'c')).toBe('b');
    expect(neighbour(['a'], 'a')).toBeUndefined();
    expect(neighbour(['a', 'b'], 'gone')).toBe('a');
  });
});

describe('researchMessage', () => {
  it('says the research came from a side session', () => {
    expect(researchMessage('Use SQLite.')).toBe('Here is what a side session found out:\n\nUse SQLite.');
  });
});
