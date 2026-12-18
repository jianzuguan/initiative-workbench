import type { Session, SessionView } from '@iw/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';
import { Icons, ViewSwitch } from '../design-system/index.ts';

const TURN_RUNNING = new Set<Session['status']>(['working', 'needs_input']);

/**
 * Chat / Terminal, in the conversation's title bar (as in Orca): the same conversation shown as the
 * workbench's chat, or as Claude Code itself in a terminal. Switching back to the chat brings in
 * whatever was typed in the terminal.
 */
export function ChatViewSwitch({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (view: SessionView) => api.setView(session.id, view),
    onSuccess: (updated) => upsertSession(queryClient, updated),
  });
  // Claude Code can't take over a turn the chat is in the middle of.
  const busy = session.view === 'chat' && TURN_RUNNING.has(session.status);
  return (
    <ViewSwitch
      label="Chat view"
      value={session.view}
      onChange={(view) => change.mutate(view)}
      disabled={busy || change.isPending}
      title={busy ? 'Wait for the turn to end, or stop it, to open the terminal' : undefined}
      error={change.error?.message}
      options={[
        { value: 'chat', label: 'Chat', icon: <Icons.Message size={12} /> },
        { value: 'terminal', label: 'Terminal', icon: <Icons.Terminal size={12} /> },
      ]}
    />
  );
}
