import { useEffect, useRef } from 'react';
import { useSessionEvents } from '../api/live.tsx';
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
    <section className="panel" data-testid="panel-conversation">
      <header>
        <h2>Conversation</h2>
      </header>
      {sessionId ? (
        <div className="rows">
          {rows.map((row) => (
            <div key={row.key} className={`row row-${row.kind}`}>
              {row.text}
            </div>
          ))}
          <div ref={end} />
        </div>
      ) : (
        <p className="empty">Pick a session or create one.</p>
      )}
    </section>
  );
}
