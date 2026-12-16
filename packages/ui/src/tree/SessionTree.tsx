import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';
import { Button, Icons, List, ListItem, Panel, StatusDot } from '../design-system/index.ts';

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
    <Panel
      title="Sessions"
      testId="panel-tree"
      actions={
        <Button onClick={() => create.mutate()} disabled={create.isPending}>
          <Icons.Plus size={14} />
          New
        </Button>
      }
    >
      <List>
        {sessions.data?.map((session) => (
          <ListItem key={session.id} selected={session.id === selectedId} onClick={() => onSelect(session.id)}>
            <StatusDot status={session.status} />
            {session.title}
          </ListItem>
        ))}
      </List>
    </Panel>
  );
}
