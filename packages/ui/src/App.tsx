import { useState } from 'react';
import { LiveProvider, useLive } from './api/live.tsx';
import { Composer } from './composer/Composer.tsx';
import { ConversationPanel } from './conversation/ConversationPanel.tsx';
import { AppFrame, ConnectionStatus } from './design-system/index.ts';
import { InboxPanel } from './inbox/InboxPanel.tsx';
import { Workbench } from './layout/Workbench.tsx';
import { InitiativeTree } from './tree/InitiativeTree.tsx';

export function App() {
  return (
    <LiveProvider>
      <Shell />
    </LiveProvider>
  );
}

function Shell() {
  const [selectedId, setSelectedId] = useState<string>();
  const { connected } = useLive();
  return (
    <AppFrame status={<ConnectionStatus connected={connected} />}>
      <Workbench
        tree={<InitiativeTree selectedId={selectedId} onSelect={setSelectedId} />}
        inbox={<InboxPanel />}
        conversation={<ConversationPanel sessionId={selectedId} />}
        composer={<Composer sessionId={selectedId} />}
      />
    </AppFrame>
  );
}
