import type { Session, StoredEvent } from '@iw/shared';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { TerminalSource } from '../design-system/index.ts';
import { connectSocket } from './socket.ts';

type Live = {
  connected: boolean;
  eventsFor(sessionId: string): StoredEvent[];
  draftFor(sessionId: string): string;
  subscribe(sessionId: string): void;
  /** A terminal session's screen, for `TerminalScreen`. */
  terminal(sessionId: string): TerminalSource & { input(data: string): void; resize(cols: number, rows: number): void };
};

type Sink = Parameters<TerminalSource['subscribe']>[0];

const LiveContext = createContext<Live | undefined>(undefined);

/** Holds the WebSocket and the live event lists; session snapshots update the TanStack Query cache. */
export function LiveProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [events, setEvents] = useState<Record<string, StoredEvent[]>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [socket, setSocket] = useState<ReturnType<typeof connectSocket>>();
  // Terminal output goes straight to the open screens, not through React state.
  const sinks = useRef(new Map<string, Set<Sink>>());

  useEffect(() => {
    const s = connectSocket({
      onConnectionChange: (isConnected) => {
        setConnected(isConnected);
        // Drafts aren't replayed: drop them rather than show stale text after a reconnect.
        setDrafts({});
        // A refused WebSocket (the token changed) only shows as a close: re-check health, which
        // brings up the sign-in page on a 401.
        if (!isConnected) queryClient.invalidateQueries({ queryKey: ['health'] });
        if (isConnected) {
          queryClient.invalidateQueries({ queryKey: ['sessions'] });
          queryClient.invalidateQueries({ queryKey: ['tree'] });
          queryClient.invalidateQueries({ queryKey: ['inbox'] });
          queryClient.invalidateQueries({ queryKey: ['ideas'] });
          queryClient.invalidateQueries({ queryKey: ['account'] });
        }
      },
      onEvent: (event) =>
        setEvents((all) => {
          const list = all[event.sessionId] ?? [];
          // A session subscribed again from the start (its terminal view closed first) replays what we have.
          if ((list.at(-1)?.seq ?? 0) >= event.seq) return all;
          return { ...all, [event.sessionId]: [...list, event] };
        }),
      onSession: (session) => {
        upsertSession(queryClient, session);
        // Status counts and titles in the tree come from sessions.
        queryClient.invalidateQueries({ queryKey: ['tree'] });
      },
      onTree: () => queryClient.invalidateQueries({ queryKey: ['tree'] }),
      onInbox: () => queryClient.invalidateQueries({ queryKey: ['inbox'] }),
      onIdeas: () => queryClient.invalidateQueries({ queryKey: ['ideas'] }),
      onAccount: () => queryClient.invalidateQueries({ queryKey: ['account'] }),
      onDraft: (sessionId, text) => setDrafts((all) => ({ ...all, [sessionId]: text })),
      onTerminal: (sessionId, data, replay) => {
        for (const sink of sinks.current.get(sessionId) ?? []) {
          if (replay) sink.reset();
          sink.write(data);
        }
      },
    });
    setSocket(s);
    return () => s.close();
  }, [queryClient]);

  // Changes only with the socket, so an open terminal screen isn't rebuilt on every event.
  const terminal = useCallback<Live['terminal']>(
    (sessionId) => ({
      subscribe: (sink) => {
        const set = sinks.current.get(sessionId) ?? new Set();
        set.add(sink);
        sinks.current.set(sessionId, set);
        socket?.attachTerminal(sessionId);
        return () => {
          set.delete(sink);
          if (!set.size) socket?.detachTerminal(sessionId);
        };
      },
      input: (data) => socket?.terminalInput(sessionId, data),
      resize: (cols, rows) => socket?.terminalResize(sessionId, cols, rows),
    }),
    [socket],
  );

  const value = useMemo<Live>(
    () => ({
      connected,
      eventsFor: (sessionId) => events[sessionId] ?? [],
      draftFor: (sessionId) => drafts[sessionId] ?? '',
      subscribe: (sessionId) => socket?.subscribe(sessionId),
      terminal,
    }),
    [connected, events, drafts, socket, terminal],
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
