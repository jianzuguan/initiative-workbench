import type { SessionView } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';
import { EmptyState, Icons, Panel, StartChoice, StartChoices } from '../design-system/index.ts';
import { findNode } from './rows.ts';

/** Where a new chat or terminal goes: in a node that holds nothing yet, or in a new one (under `parentId`, or at the top). */
export type NewSession = ({ nodeId: string } | { parentId?: string }) & { view?: SessionView };

/** Starts a chat or terminal, puts it in the tree, and hands its node's id to `onStarted` (which opens it). */
export function useNewSession(onStarted: (id: string, placement: NewSession) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (placement: NewSession) =>
      api.createSession(
        'nodeId' in placement
          ? placement
          : {
              title: `${placement.view === 'terminal' ? 'Terminal' : 'Chat'} ${new Date().toLocaleTimeString()}`,
              ...placement,
            },
      ),
    onSuccess: (session, placement) => {
      upsertSession(queryClient, session);
      queryClient.invalidateQueries({ queryKey: ['tree'] });
      onStarted(session.id, placement);
    },
  });
}

/**
 * The main panel while the picked node holds nothing yet: two large buttons to start a chat or a terminal in it. The node
 * keeps its name and what is under it, and what was started opens in this panel's place.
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
  const name = node?.node.name ?? '';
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
            onClick={() => start.mutate({ nodeId })}
          />
          <StartChoice
            icon={<Icons.Terminal size={32} />}
            label="Start a terminal"
            description="A shell in this node"
            disabled={start.isPending || !node}
            onClick={() => start.mutate({ nodeId, view: 'terminal' })}
          />
        </StartChoices>
      )}
      {start.error && <EmptyState>Couldn't start that: {start.error.message}</EmptyState>}
    </Panel>
  );
}
