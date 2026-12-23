import type { StoredEvent } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { branchLabel, contextLabel, shortTokens } from '../src/composer/session-place.ts';

describe('branchLabel', () => {
  it('is undefined until git has answered', () => {
    expect(branchLabel(undefined)).toBeUndefined();
  });

  it('names the branch', () => {
    expect(branchLabel({ branch: 'feature/x', detachedAt: null })).toBe('feature/x');
  });

  it('gives the commit when HEAD is detached', () => {
    expect(branchLabel({ branch: null, detachedAt: '1a2b3c4' })).toBe('detached at 1a2b3c4');
  });

  it('is null outside a git repo', () => {
    expect(branchLabel({ branch: null, detachedAt: null })).toBeNull();
  });
});

describe('shortTokens', () => {
  it('keeps small counts and shortens thousands and millions', () => {
    expect(shortTokens(0)).toBe('0');
    expect(shortTokens(999)).toBe('999');
    expect(shortTokens(1000)).toBe('1k');
    expect(shortTokens(45_499)).toBe('45k');
    expect(shortTokens(999_499)).toBe('999k');
    expect(shortTokens(1_000_000)).toBe('1M');
    expect(shortTokens(1_250_000)).toBe('1.3M');
  });
});

describe('contextLabel', () => {
  const event = (seq: number, body: StoredEvent['body']): StoredEvent => ({
    sessionId: 's',
    seq,
    createdAt: '2026-12-23T10:00:00Z',
    body,
  });

  it('is null until a turn has reported the context window', () => {
    expect(contextLabel([])).toBeNull();
    expect(contextLabel([event(1, { type: 'user_message', text: 'hi' })])).toBeNull();
  });

  it('shows the latest report: used, window and percent', () => {
    const events = [
      event(1, { type: 'context', usedTokens: 12_000, maxTokens: 200_000 }),
      event(2, { type: 'user_message', text: 'more' }),
      event(3, { type: 'context', usedTokens: 45_400, maxTokens: 200_000 }),
      event(4, { type: 'status', status: 'idle' }),
    ];
    expect(contextLabel(events)).toBe('45k / 200k · 23%');
  });

  it('can go past 100% and ignores a report with no window', () => {
    expect(contextLabel([event(1, { type: 'context', usedTokens: 210_000, maxTokens: 200_000 })])).toBe(
      '210k / 200k · 105%',
    );
    expect(contextLabel([event(1, { type: 'context', usedTokens: 5, maxTokens: 0 })])).toBeNull();
  });
});
