import { useQuery } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { useSessionEvents } from '../api/live.tsx';
import { SessionPlace } from '../design-system/index.ts';
import { branchLabel, contextLabel } from './session-place.ts';

/**
 * The session's folder, branch, context window and Claude session id. The branch is read again each time the
 * session's status changes (a turn may have switched it) and every 15 seconds (a terminal may have).
 */
export function SessionPlaceRow({ sessionId }: { sessionId: string }) {
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const session = sessions.data?.find((s) => s.id === sessionId);
  const context = contextLabel(useSessionEvents(sessionId));
  const git = useQuery({
    queryKey: ['session-git', sessionId, session?.status],
    queryFn: () => api.sessionGit(sessionId),
    enabled: session !== undefined,
    refetchInterval: 15_000,
    placeholderData: (previous) => previous,
  });
  if (!session) return null;
  return (
    <SessionPlace
      sessionId={session.engineSessionId}
      folder={session.cwd}
      branch={branchLabel(git.data)}
      context={context}
    />
  );
}
