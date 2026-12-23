import type { Session, SessionView } from '@iw/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';
import { Icons, ViewSwitch } from '../design-system/index.ts';

const TURN_RUNNING = new Set<Session['status']>(['working', 'needs_input']);

/**
 * Chat / Terminal, in the title bar (as in Orca): turns the node from one into the other on the same Claude Code
 * conversation. The terminal opens Claude Code on it; the chat brings in whatever was typed in the terminal.
 */
export function ChatViewSwitch({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (view: SessionView) => api.setView(session.id, view),
    onSuccess: (updated) => upsertSession(queryClient, updated),
  });
  // Claude Code can't take over a turn the chat is in the middle of, and a plain shell has nothing to chat with.
  const blocked =
    session.view === 'chat'
      ? TURN_RUNNING.has(session.status) && 'Wait for the turn to end, or stop it, to open the terminal'
      : !session.hasConversation && 'Run claude in this terminal and send it a message, to continue it as a chat';
  return (
    <ViewSwitch
      label="Chat or terminal"
      value={session.view}
      onChange={(view) => change.mutate(view)}
      disabled={!!blocked || change.isPending}
      title={blocked || undefined}
      error={change.error?.message}
      options={[
        { value: 'chat', label: 'Chat', icon: <Icons.Message size={12} /> },
        { value: 'terminal', label: 'Terminal', icon: <Icons.Terminal size={12} /> },
      ]}
    />
  );
}
