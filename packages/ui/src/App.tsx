import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from './api/http.ts';
import { LiveProvider, useLive } from './api/live.tsx';
import { Composer } from './composer/Composer.tsx';
import { ConversationPanel } from './conversation/ConversationPanel.tsx';
import { AppFrame, ConnectionStatus } from './design-system/index.ts';
import { IdeasButton } from './ideas/IdeasDialog.tsx';
import { InboxPanel } from './inbox/InboxPanel.tsx';
import { Workbench } from './layout/Workbench.tsx';
import { TerminalPane } from './terminal/TerminalPane.tsx';
import { InitiativeTree } from './tree/InitiativeTree.tsx';
import { VocabularyButton } from './voice/VocabularyButton.tsx';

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
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const selected = sessions.data?.find((s) => s.id === selectedId);
  return (
    <AppFrame
      status={<ConnectionStatus connected={connected} />}
      actions={
        <>
          <VocabularyButton />
          <IdeasButton />
        </>
      }
    >
      <Workbench
        tree={<InitiativeTree selectedId={selectedId} onSelect={setSelectedId} />}
        inbox={<InboxPanel onOpen={setSelectedId} />}
        conversation={<ConversationPanel sessionId={selectedId} />}
        composer={<Composer sessionId={selectedId} />}
        terminal={
          selected?.kind === 'terminal' ? (
            <TerminalPane key={selected.id} sessionId={selected.id} title={selected.title} />
          ) : undefined
        }
      />
    </AppFrame>
  );
}
