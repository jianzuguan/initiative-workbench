import { type ReactNode, useMemo } from 'react';
import { useLive } from '../api/live.tsx';
import { Panel, TerminalScreen } from '../design-system/index.ts';

type Props = {
  sessionId: string;
  title: string;
  /** The screen's name for screen readers; `Terminal <title>` by default. */
  label?: string;
  actions?: ReactNode;
  testId?: string;
};

/** The main area for a terminal session (its shell) or a chat's terminal view (Claude Code), full height. */
export function TerminalPane({ sessionId, title, label, actions, testId = 'panel-terminal' }: Props) {
  const { terminal } = useLive();
  const source = useMemo(() => terminal(sessionId), [terminal, sessionId]);
  return (
    <Panel title={title} testId={testId} actions={actions}>
      <TerminalScreen
        label={label ?? `Terminal ${title}`}
        source={source}
        onInput={(data) => source.input(data)}
        onResize={(cols, rows) => source.resize(cols, rows)}
      />
    </Panel>
  );
}
