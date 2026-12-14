import { EmptyState, Panel } from '../design-system/index.ts';

export function InboxPanel() {
  return (
    <Panel title="Inbox" testId="panel-inbox">
      <EmptyState>Questions, permission requests and reviews will land here (milestone 5).</EmptyState>
    </Panel>
  );
}
