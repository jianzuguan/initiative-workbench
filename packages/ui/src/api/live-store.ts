import type { StoredEvent } from '@iw/shared';

const NO_EVENTS: StoredEvent[] = [];

/**
 * Live events and drafts, per session, outside React state. Components read one session with
 * `useSyncExternalStore`, so an event or a streamed draft re-renders only the views of that session,
 * not every component under the provider.
 */
export function createLiveStore() {
  const events = new Map<string, StoredEvent[]>();
  /** The list handed to React for each session, copied once per change rather than once per event. */
  const snapshots = new Map<string, StoredEvent[]>();
  const drafts = new Map<string, string>();
  const listeners = new Map<string, Set<() => void>>();

  const notify = (sessionId: string) => {
    for (const listener of listeners.get(sessionId) ?? []) listener();
  };

  return {
    /** Adds an event unless it is already held: a session subscribed again from the start replays what we have. */
    addEvent(event: StoredEvent): void {
      const list = events.get(event.sessionId) ?? [];
      if ((list.at(-1)?.seq ?? 0) >= event.seq) return;
      list.push(event);
      events.set(event.sessionId, list);
      snapshots.delete(event.sessionId);
      notify(event.sessionId);
    },
    setDraft(sessionId: string, text: string): void {
      if ((drafts.get(sessionId) ?? '') === text) return;
      drafts.set(sessionId, text);
      notify(sessionId);
    },
    /** Drafts aren't replayed after a reconnect, so they are dropped rather than left stale. */
    clearDrafts(): void {
      const ids = [...drafts.keys()];
      drafts.clear();
      for (const id of ids) notify(id);
    },
    events(sessionId: string): StoredEvent[] {
      const cached = snapshots.get(sessionId);
      if (cached) return cached;
      const list = events.get(sessionId);
      if (!list) return NO_EVENTS;
      const snapshot = [...list];
      snapshots.set(sessionId, snapshot);
      return snapshot;
    },
    draft(sessionId: string): string {
      return drafts.get(sessionId) ?? '';
    },
    /** Calls `listener` whenever the session's events or draft change. Returns the unsubscribe. */
    subscribe(sessionId: string, listener: () => void): () => void {
      const set = listeners.get(sessionId) ?? new Set();
      set.add(listener);
      listeners.set(sessionId, set);
      return () => {
        set.delete(listener);
        if (!set.size) listeners.delete(sessionId);
      };
    },
  };
}

export type LiveStore = ReturnType<typeof createLiveStore>;
