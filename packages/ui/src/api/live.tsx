import type { Session, StoredEvent } from '@iw/shared';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { connectSocket } from './socket.ts';

type Live = {
  connected: boolean;
  eventsFor(sessionId: string): StoredEvent[];
  draftFor(sessionId: string): string;
  subscribe(sessionId: string): void;
};

const LiveContext = createContext<Live | undefined>(undefined);

/** Holds the WebSocket and the live event lists; session snapshots update the TanStack Query cache. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [events, setEvents] = useState<Record<string, StoredEvent[]>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [socket, setSocket] = useState<ReturnType<typeof connectSocket>>();

  useEffect(() => {
    const s = connectSocket({
      onConnectionChange: (isConnected) => {
        setConnected(isConnected);
        // Drafts aren't replayed: drop them rather than show stale text after a reconnect.
        setDrafts({});
        if (isConnected) {
          queryClient.invalidateQueries({ queryKey: ['sessions'] });
          queryClient.invalidateQueries({ queryKey: ['tree'] });
        }
      },
      onEvent: (event) => setEvents((all) => ({ ...all, [event.sessionId]: [...(all[event.sessionId] ?? []), event] })),
      onSession: (session) => {
        upsertSession(queryClient, session);
        // Status counts and titles in the tree come from sessions.
        queryClient.invalidateQueries({ queryKey: ['tree'] });
      },
      onTree: () => queryClient.invalidateQueries({ queryKey: ['tree'] }),
      onDraft: (sessionId, text) => setDrafts((all) => ({ ...all, [sessionId]: text })),
    });
    setSocket(s);
    return () => s.close();
  }, [queryClient]);

  const value = useMemo<Live>(
    () => ({
      connected,
      eventsFor: (sessionId) => events[sessionId] ?? [],
      draftFor: (sessionId) => drafts[sessionId] ?? '',
      subscribe: (sessionId) => socket?.subscribe(sessionId),
    }),
    [connected, events, drafts, socket],
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): Live {
  const live = useContext(LiveContext);
  if (!live) throw new Error('useLive must be used inside LiveProvider');
  return live;
}

export function useSessionEvents(sessionId: string | undefined): StoredEvent[] {
  const live = useLive();
  useEffect(() => {
    if (sessionId) live.subscribe(sessionId);
  }, [sessionId, live]);
  return sessionId ? live.eventsFor(sessionId) : [];
}

/** Puts the latest snapshot of a session into the cached session list (newest first). */
export function upsertSession(queryClient: QueryClient, session: Session): void {
  queryClient.setQueryData<Session[]>(['sessions'], (list = []) =>
    list.some((s) => s.id === session.id) ? list.map((s) => (s.id === session.id ? session : s)) : [session, ...list],
  );
}

/** What Claude is typing in a session right now (`''` when nothing). */
export function useDraft(sessionId: string | undefined): string {
  const live = useLive();
  return sessionId ? live.draftFor(sessionId) : '';
}
