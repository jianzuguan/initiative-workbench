import { type ReactNode, useMemo } from 'react';
import { useLive } from '../api/live.tsx';
import { Panel, TerminalScreen } from '../design-system/index.ts';

type Props = { sessionId: string; title: string; actions?: ReactNode };

/** The main area for a node holding a terminal, full height. */
export function TerminalPane({ sessionId, title, actions }: Props) {
  const { terminal } = useLive();
  const source = useMemo(() => terminal(sessionId), [terminal, sessionId]);
  return (
    <Panel title={title} testId="panel-terminal" actions={actions}>
      <TerminalScreen
        label={`Terminal ${title}`}
        source={source}
        onInput={(data) => source.input(data)}
        onResize={(cols, rows) => source.resize(cols, rows)}
      />
    </Panel>
  );
}
