import { useMemo } from 'react';
import { useLive } from '../api/live.tsx';
import { Panel, TerminalScreen } from '../design-system/index.ts';

/** The main area for a terminal session: its shell, full height. */
export function TerminalPane({ sessionId, title }: { sessionId: string; title: string }) {
  const { terminal } = useLive();
  const source = useMemo(() => terminal(sessionId), [terminal, sessionId]);
  return (
    <Panel title={title} testId="panel-terminal">
      <TerminalScreen
        label={`Terminal ${title}`}
        source={source}
        onInput={(data) => source.input(data)}
        onResize={(cols, rows) => source.resize(cols, rows)}
      />
    </Panel>
  );
}
