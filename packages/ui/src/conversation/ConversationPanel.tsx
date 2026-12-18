import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../api/http.ts';
import { useDraft, useSessionEvents } from '../api/live.tsx';
import {
  EmptyState,
  FinalAnswer,
  LiveDraft,
  Message,
  Panel,
  ToolCall,
  Transcript,
  WorkingOut,
} from '../design-system/index.ts';
import { compact, endNotice, summarize, type Turn, toTurns, type WorkItem } from '../render/turns.ts';
import { ChatViewSwitch } from './ChatViewSwitch.tsx';

export function ConversationPanel({ sessionId }: { sessionId: string | undefined }) {
  const turns = toTurns(useSessionEvents(sessionId));
  const draft = useDraft(sessionId);
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const session = sessions.data?.find((s) => s.id === sessionId);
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
            <TurnView key={turn.key} turn={turn} />
          ))}
          {draft && <LiveDraft text={draft} />}
          <div ref={end} />
        </Transcript>
      ) : (
        <EmptyState>Pick a session or create one.</EmptyState>
      )}
    </Panel>
  );
}

function TurnView({ turn }: { turn: Turn }) {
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
      {turn.final !== undefined && <FinalAnswer markdown={turn.final} />}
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
