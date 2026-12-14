import { useEffect, useRef } from 'react';
import { useSessionEvents } from '../api/live.tsx';
import { EmptyState, Message, Panel, Transcript } from '../design-system/index.ts';
import { toRows } from '../render/events.ts';

export function ConversationPanel({ sessionId }: { sessionId: string | undefined }) {
  const rows = toRows(useSessionEvents(sessionId));
  const end = useRef<HTMLDivElement>(null);
  const lastKey = rows.at(-1)?.key;
  // Keep the newest row in view whenever one arrives.
  // biome-ignore lint/correctness/useExhaustiveDependencies: lastKey is the trigger, not a value used inside.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [lastKey]);

  return (
    <Panel title="Conversation" testId="panel-conversation">
      {sessionId ? (
        <Transcript>
          {rows.map((row) => (
            <Message key={row.key} kind={row.kind}>
              {row.text}
            </Message>
          ))}
          <div ref={end} />
        </Transcript>
      ) : (
        <EmptyState>Pick a session or create one.</EmptyState>
      )}
    </Panel>
  );
}
