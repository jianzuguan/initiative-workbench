import type { Session, StoredEvent } from '@iw/shared';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { TerminalSource } from '../design-system/index.ts';
import { createLiveStore, type LiveStore } from './live-store.ts';
import { connectSocket } from './socket.ts';

type Live = {
  connected: boolean;
  /** Events and drafts per session. Read through `useSessionEvents` and `useDraft`. */
  store: LiveStore;
  subscribe(sessionId: string): void;
  /** A terminal session's screen, for `TerminalScreen`. */
  terminal(sessionId: string): TerminalSource & { input(data: string): void; resize(cols: number, rows: number): void };
};

type Sink = Parameters<TerminalSource['subscribe']>[0];

const LiveContext = createContext<Live | undefined>(undefined);

/**
 * Holds the WebSocket. Events and drafts go to a store outside React state, so streaming text
 * re-renders only the conversation that shows it; the context itself changes only with the connection.
 * Session snapshots update the TanStack Query cache.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [connected, setConnected] = useState(false);
  const [store] = useState(createLiveStore);
  const [socket, setSocket] = useState<ReturnType<typeof connectSocket>>();
  // Terminal output goes straight to the open screens, not through React state.
  const sinks = useRef(new Map<string, Set<Sink>>());

  useEffect(() => {
    const s = connectSocket({
      onConnectionChange: (isConnected) => {
        setConnected(isConnected);
        // Drafts aren't replayed: drop them rather than show stale text after a reconnect.
        store.clearDrafts();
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
      onEvent: (event) => store.addEvent(event),
      onSession: (session) => {
        upsertSession(queryClient, session);
        // Status counts and titles in the tree come from sessions.
        queryClient.invalidateQueries({ queryKey: ['tree'] });
      },
      onTree: () => queryClient.invalidateQueries({ queryKey: ['tree'] }),
      onInbox: () => queryClient.invalidateQueries({ queryKey: ['inbox'] }),
      onIdeas: () => queryClient.invalidateQueries({ queryKey: ['ideas'] }),
      onAccount: () => queryClient.invalidateQueries({ queryKey: ['account'] }),
      onDraft: (sessionId, text) => store.setDraft(sessionId, text),
      onTerminal: (sessionId, data, replay) => {
        for (const sink of sinks.current.get(sessionId) ?? []) {
          if (replay) sink.reset();
          sink.write(data);
        }
      },
    });
    setSocket(s);
    return () => s.close();
  }, [queryClient, store]);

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
      store,
      subscribe: (sessionId) => socket?.subscribe(sessionId),
      terminal,
    }),
    [connected, store, socket, terminal],
  );
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): Live {
  const live = useContext(LiveContext);
  if (!live) throw new Error('useLive must be used inside LiveProvider');
  return live;
}

const NO_EVENTS: StoredEvent[] = [];
const noop = () => () => {};

/** Re-renders the caller when this session's events or draft change, and only then. */
function useSessionStore<T>(sessionId: string | undefined, read: (store: LiveStore, id: string) => T, none: T): T {
  const { store } = useLive();
  const subscribe = useCallback(
    (listener: () => void) => (sessionId ? store.subscribe(sessionId, listener) : noop()),
    [store, sessionId],
  );
  return useSyncExternalStore(subscribe, () => (sessionId ? read(store, sessionId) : none));
}

export function useSessionEvents(sessionId: string | undefined): StoredEvent[] {
  const { subscribe } = useLive();
  useEffect(() => {
    if (sessionId) subscribe(sessionId);
  }, [sessionId, subscribe]);
  return useSessionStore(sessionId, (store, id) => store.events(id), NO_EVENTS);
}

/** Puts the latest snapshot of a session into the cached session list (newest first). */
export function upsertSession(queryClient: QueryClient, session: Session): void {
  queryClient.setQueryData<Session[]>(['sessions'], (list = []) =>
    list.some((s) => s.id === session.id) ? list.map((s) => (s.id === session.id ? session : s)) : [session, ...list],
  );
}

/** What Claude is typing in a session right now (`''` when nothing). */
export function useDraft(sessionId: string | undefined): string {
  return useSessionStore(sessionId, (store, id) => store.draft(id), '');
}
