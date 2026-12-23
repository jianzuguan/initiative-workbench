import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../api/http.ts';
import { upsertSession, useDraft, useSessionEvents } from '../api/live.tsx';
import {
  Button,
  EmptyState,
  FinalAnswer,
  Icons,
  LiveDraft,
  Message,
  Panel,
  ToolCall,
  Transcript,
  WorkingOut,
} from '../design-system/index.ts';
import { compact, endNotice, summarize, type Turn, toTurns, type WorkItem } from '../render/turns.ts';
import { ChatViewSwitch } from './ChatViewSwitch.tsx';

type Props = {
  sessionId: string | undefined;
  /** Opens a session, such as a fork just made from one of this conversation's turns. */
  onSelect(id: string): void;
};

const TURN_IN_FLIGHT = new Set(['working', 'needs_input']);

export function ConversationPanel({ sessionId, onSelect }: Props) {
  const queryClient = useQueryClient();
  const turns = toTurns(useSessionEvents(sessionId));
  const draft = useDraft(sessionId);
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const session = sessions.data?.find((s) => s.id === sessionId);
  // Like Claude Code's "Fork session from here": a new chat holding the conversation up to that turn.
  const fork = useMutation({
    mutationFn: (at: { sessionId: string; atSeq: number }) => api.branchSession(at.sessionId, { atSeq: at.atSeq }),
    onSuccess: (branch) => {
      upsertSession(queryClient, branch);
      queryClient.invalidateQueries({ queryKey: ['tree'] });
      onSelect(branch.id);
    },
  });
  const canFork =
    session?.kind !== 'terminal' &&
    session?.view !== 'terminal' &&
    !session?.archivedAt &&
    !TURN_IN_FLIGHT.has(session?.status ?? '') &&
    !fork.isPending;
  const end = useRef<HTMLDivElement>(null);
  const last = turns.at(-1);
  const lastKey = last && `${last.key}:${last.working.length}:${last.state}:${draft.length}`;
  // Keep the newest turn in view whenever it changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lastKey is the trigger, not a value used inside.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [lastKey]);

  return (
    <Panel
      title="Conversation"
      testId="panel-conversation"
      actions={session && session.kind !== 'terminal' && <ChatViewSwitch session={session} />}
    >
      {sessionId ? (
        <Transcript>
          {turns.map((turn) => (
            <TurnView
              key={turn.key}
              turn={turn}
              onFork={
                canFork && turn.endSeq !== undefined
                  ? () => fork.mutate({ sessionId, atSeq: turn.endSeq as number })
                  : undefined
              }
            />
          ))}
          {draft && <LiveDraft text={draft} />}
          {/* Only for this chat: a failed fork elsewhere isn't this conversation's. */}
          {fork.error && fork.variables?.sessionId === sessionId && (
            <Message kind="notice">Couldn't fork: {fork.error.message}</Message>
          )}
          <div ref={end} />
        </Transcript>
      ) : (
        <EmptyState>Pick a session or create one.</EmptyState>
      )}
    </Panel>
  );
}

function TurnView({ turn, onFork }: { turn: Turn; onFork: (() => void) | undefined }) {
  const notice = endNotice(turn);
  return (
    <>
      {turn.prompt !== undefined && <Message kind="user">{turn.prompt}</Message>}
      {(turn.working.length > 0 || turn.state === 'running') && (
        <WorkingOut summary={summarize(turn)} running={turn.state === 'running'}>
          {turn.working.map((item) => (
            <Item key={item.key} item={item} />
          ))}
        </WorkingOut>
      )}
      {turn.final !== undefined && (
        <FinalAnswer
          markdown={turn.final}
          actions={
            onFork && (
              <Button variant="ghost" size="xs" onClick={onFork} title="A new chat with the conversation up to here">
                <Icons.Fork size={12} /> Fork from here
              </Button>
            )
          }
        />
      )}
      {notice && <Message kind="notice">{notice}</Message>}
    </>
  );
}

function Item({ item }: { item: WorkItem }) {
  switch (item.kind) {
    case 'tool':
      return (
        <ToolCall
          name={item.name}
          input={compact(item.input)}
          result={item.result && compact(item.result.output)}
          isError={item.result?.isError}
        />
      );
    case 'notice':
      return <Message kind="notice">{item.text}</Message>;
    default:
      return <Message kind="assistant">{item.text}</Message>;
  }
}
