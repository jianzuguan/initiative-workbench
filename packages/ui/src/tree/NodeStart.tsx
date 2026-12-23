import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';
import { EmptyState, Icons, Panel, StartChoice, StartChoices } from '../design-system/index.ts';
import { findNode } from './rows.ts';

/** Where a new chat or terminal goes: under a node or session, or (no parent) in Unsorted. */
export type NewSession = { parentId?: string; kind?: 'terminal' };

/** Starts a chat or terminal, puts it in the tree, and hands its id to `onStarted` (which opens it). */
export function useNewSession(onStarted: (id: string, placement: NewSession) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (placement: NewSession) =>
      api.createSession({
        title: `${placement.kind === 'terminal' ? 'Terminal' : 'Chat'} ${new Date().toLocaleTimeString()}`,
        ...placement,
      }),
    onSuccess: (session, placement) => {
      upsertSession(queryClient, session);
      queryClient.invalidateQueries({ queryKey: ['tree'] });
      onStarted(session.id, placement);
    },
  });
}

/**
 * The main panel while a generic node is picked in the tree: two large buttons to start a chat or a terminal in it.
 * The new session opens in its place, and the tree opens the node so its row shows.
 */
export function NodeStartPanel({
  nodeId,
  onStarted,
}: {
  nodeId: string;
  onStarted(id: string, placement: NewSession): void;
}) {
  const tree = useQuery({ queryKey: ['tree'], queryFn: api.tree });
  const node = tree.data && findNode(tree.data, nodeId);
  const start = useNewSession(onStarted);
  const name = node?.name ?? '';
  return (
    <Panel title={name} testId="panel-node">
      {tree.data && !node ? (
        <EmptyState>This node is no longer in the tree.</EmptyState>
      ) : (
        <StartChoices label={`Start in ${name}`}>
          <StartChoice
            icon={<Icons.NewChat size={32} />}
            label="Start a chat"
            description="A Claude agent in this node"
            disabled={start.isPending || !node}
            onClick={() => start.mutate({ parentId: nodeId })}
          />
          <StartChoice
            icon={<Icons.Terminal size={32} />}
            label="Start a terminal"
            description="A shell in this node"
            disabled={start.isPending || !node}
            onClick={() => start.mutate({ parentId: nodeId, kind: 'terminal' })}
          />
        </StartChoices>
      )}
      {start.error && <EmptyState>Couldn't start that: {start.error.message}</EmptyState>}
    </Panel>
  );
}
