import type { StoredEvent } from '@iw/shared';
import { describe, expect, it, vi } from 'vitest';
import { createLiveStore } from '../src/api/live-store.ts';

const event = (sessionId: string, seq: number): StoredEvent => ({
  sessionId,
  seq,
  createdAt: '2026-12-17T00:00:00Z',
  body: { type: 'user_message', text: `m${seq}` },
});

describe('live store', () => {
  it('keeps events per session, in arrival order', () => {
    const store = createLiveStore();
    store.addEvent(event('a', 1));
    store.addEvent(event('b', 1));
    store.addEvent(event('a', 2));
    expect(store.events('a').map((e) => e.seq)).toEqual([1, 2]);
    expect(store.events('b').map((e) => e.seq)).toEqual([1]);
    expect(store.events('c')).toEqual([]);
  });

  it('ignores an event it already holds, as when a session is subscribed again from the start', () => {
    const store = createLiveStore();
    const listener = vi.fn();
    store.subscribe('a', listener);
    store.addEvent(event('a', 1));
    store.addEvent(event('a', 2));
    const held = store.events('a');
    store.addEvent(event('a', 1));
    store.addEvent(event('a', 2));
    expect(store.events('a')).toBe(held);
    expect(listener).toHaveBeenCalledTimes(2);
    store.addEvent(event('a', 3));
    expect(store.events('a').map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it('returns the same list until the session changes, then a new one', () => {
    const store = createLiveStore();
    expect(store.events('a')).toBe(store.events('a'));
    store.addEvent(event('a', 1));
    const first = store.events('a');
    expect(store.events('a')).toBe(first);
    store.addEvent(event('b', 1));
    expect(store.events('a')).toBe(first);
    store.addEvent(event('a', 2));
    const second = store.events('a');
    expect(second).not.toBe(first);
    // A list already handed out is never changed afterwards.
    expect(first.map((e) => e.seq)).toEqual([1]);
    expect(second.map((e) => e.seq)).toEqual([1, 2]);
  });

  it('notifies only the listeners of the session that changed', () => {
    const store = createLiveStore();
    const a = vi.fn();
    const b = vi.fn();
    store.subscribe('a', a);
    store.subscribe('b', b);
    store.addEvent(event('a', 1));
    store.setDraft('a', 'typing');
    expect(a).toHaveBeenCalledTimes(2);
    expect(b).not.toHaveBeenCalled();
  });

  it('stops notifying after unsubscribe, keeping other listeners', () => {
    const store = createLiveStore();
    const gone = vi.fn();
    const kept = vi.fn();
    const unsubscribe = store.subscribe('a', gone);
    store.subscribe('a', kept);
    unsubscribe();
    store.addEvent(event('a', 1));
    expect(gone).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
    const last = store.subscribe('b', gone);
    last();
    store.addEvent(event('b', 1));
    expect(gone).not.toHaveBeenCalled();
  });

  it('holds a draft per session and ignores a repeat of the same text', () => {
    const store = createLiveStore();
    const listener = vi.fn();
    store.subscribe('a', listener);
    expect(store.draft('a')).toBe('');
    store.setDraft('a', 'Hel');
    store.setDraft('a', 'Hel');
    expect(store.draft('a')).toBe('Hel');
    expect(store.draft('b')).toBe('');
    expect(listener).toHaveBeenCalledTimes(1);
    store.setDraft('a', '');
    expect(store.draft('a')).toBe('');
    expect(listener).toHaveBeenCalledTimes(2);
    // Clearing a draft that isn't there is not a change.
    store.setDraft('a', '');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('clears every draft, telling only the sessions that had one', () => {
    const store = createLiveStore();
    const a = vi.fn();
    const b = vi.fn();
    store.subscribe('a', a);
    store.subscribe('b', b);
    store.setDraft('a', 'one');
    a.mockClear();
    store.clearDrafts();
    expect(store.draft('a')).toBe('');
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
    store.setDraft('a', 'one');
    expect(a).toHaveBeenCalledTimes(2);
  });
});
