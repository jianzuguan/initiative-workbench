import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';

type Props = { selectedId: string | undefined; onSelect(id: string): void };

/** Milestone 1: a flat session list. Initiatives, groups and features arrive in milestone 3. */
export function SessionTree({ selectedId, onSelect }: Props) {
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const create = useMutation({
    mutationFn: () => api.createSession({ title: `Session ${new Date().toLocaleTimeString()}` }),
    onSuccess: (session) => {
      upsertSession(queryClient, session);
      onSelect(session.id);
    },
  });

  return (
    <section className="panel" data-testid="panel-tree">
      <header>
        <h2>Sessions</h2>
        <button type="button" onClick={() => create.mutate()} disabled={create.isPending}>
          New
        </button>
      </header>
      <ul className="tree">
        {sessions.data?.map((session) => (
          <li key={session.id}>
            <button
              type="button"
              className={session.id === selectedId ? 'selected' : undefined}
              onClick={() => onSelect(session.id)}
            >
              <span className={`badge status-${session.status}`} title={session.status} />
              {session.title}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
