import { useState } from 'react';
import { LiveProvider, useLive } from './api/live.tsx';
import { Composer } from './composer/Composer.tsx';
import { ConversationPanel } from './conversation/ConversationPanel.tsx';
import { InboxPanel } from './inbox/InboxPanel.tsx';
import { Workbench } from './layout/Workbench.tsx';
import { SessionTree } from './tree/SessionTree.tsx';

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
    <div className="app">
      <div className={`connection ${connected ? 'online' : 'offline'}`} data-testid="connection">
        {connected ? 'Connected' : 'Reconnecting…'}
      </div>
      <Workbench
        tree={<SessionTree selectedId={selectedId} onSelect={setSelectedId} />}
        inbox={<InboxPanel />}
        conversation={<ConversationPanel sessionId={selectedId} />}
        composer={<Composer sessionId={selectedId} />}
      />
    </div>
  );
}
