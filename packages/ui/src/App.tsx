import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ClaudeSignIn } from './account/ClaudeSignIn.tsx';
import { api } from './api/http.ts';
import { LiveProvider, useLive } from './api/live.tsx';
import { forgetToken, SignInNeeded, savedToken } from './api/token.ts';
import { Composer } from './composer/Composer.tsx';
import { ChatViewSwitch } from './conversation/ChatViewSwitch.tsx';
import { ConversationPanel } from './conversation/ConversationPanel.tsx';
import { AppFrame, Button, ConnectionStatus, Icons } from './design-system/index.ts';
import { IdeasButton } from './ideas/IdeasDialog.tsx';
import { InboxPanel } from './inbox/InboxPanel.tsx';
import { Workbench } from './layout/Workbench.tsx';
import type { Selection } from './plugins/bridge.ts';
import { PluginPanel } from './plugins/PluginPanel.tsx';
import { ServersButton } from './servers/ServersButton.tsx';
import { SettingsButton } from './settings/SettingsButton.tsx';
import { SignIn } from './signin/SignIn.tsx';
import { TerminalPane } from './terminal/TerminalPane.tsx';
import { NodeStartPanel } from './tree/NodeStart.tsx';
import { TreePanel } from './tree/TreePanel.tsx';
import { VocabularyButton } from './voice/VocabularyButton.tsx';

export function App() {
  const queryClient = useQueryClient();
  const health = useQuery({
    queryKey: ['health'],
    queryFn: api.health,
    retry: (failures, error) => !(error instanceof SignInNeeded) && failures < 3,
  });
  if (health.error instanceof SignInNeeded) return <SignIn onSignedIn={() => queryClient.resetQueries()} />;
  // Until the first answer, don't open the workbench: it may need a token first. A server that
  // is down fails fast, and then the workbench opens showing it is reconnecting.
  if (health.isPending && health.failureCount === 0) return null;
  return (
    <LiveProvider>
      <Shell />
    </LiveProvider>
  );
}

function Shell() {
  // What the main panel shows: a chat or terminal, a generic node's start buttons, or a plugin's panel.
  const [selection, setSelection] = useState<Selection | { kind: 'plugin'; id: string }>();
  const selectedId = selection?.kind === 'session' ? selection.id : undefined;
  const setSelectedId = (id: string) => setSelection({ kind: 'session', id });
  // Bumped to move the keyboard into the prompt box.
  const [focusRequest, setFocusRequest] = useState(0);
  const { connected } = useLive();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: api.sessions });
  const selected = sessions.data?.find((s) => s.id === selectedId);
  const plugins = useQuery({ queryKey: ['plugins'], queryFn: api.plugins });
  const enabled = plugins.data?.plugins.filter((p) => p.enabled) ?? [];
  const mainPlugins = enabled.filter((p) => p.place === 'main');
  const shownPlugin = selection?.kind === 'plugin' ? mainPlugins.find((p) => p.id === selection.id) : undefined;
  return (
    <AppFrame
      status={<ConnectionStatus connected={connected} />}
      banner={<ClaudeSignIn />}
      actions={
        <>
          {mainPlugins.map((plugin) => (
            <Button
              key={plugin.id}
              size="xs"
              variant="ghost"
              onClick={() => setSelection({ kind: 'plugin', id: plugin.id })}
            >
              <Icons.Plugin size={12} />
              {plugin.name}
            </Button>
          ))}
          <VocabularyButton />
          <IdeasButton />
          <ServersButton />
          <SettingsButton />
          {savedToken() && <SignOutButton />}
        </>
      }
    >
      <Workbench
        tree={
          <TreePanel
            selectedId={selectedId}
            onSelect={setSelectedId}
            selectedNodeId={selection?.kind === 'node' ? selection.id : undefined}
            onSelectNode={(id) => setSelection({ kind: 'node', id })}
          />
        }
        inbox={<InboxPanel onOpen={setSelectedId} />}
        conversation={<ConversationPanel sessionId={selectedId} onSelect={setSelectedId} />}
        composer={<Composer sessionId={selectedId} focusRequest={focusRequest} />}
        cover={
          selection?.kind === 'node' ? (
            <NodeStartPanel
              key={selection.id}
              nodeId={selection.id}
              onStarted={(id, placement) => {
                setSelectedId(id);
                // A new chat takes the keyboard in its prompt box; a terminal focuses its own screen.
                if (placement.kind !== 'terminal') setFocusRequest((n) => n + 1);
              }}
            />
          ) : shownPlugin ? (
            <PluginPanel key={shownPlugin.id} plugin={shownPlugin} onOpen={setSelection} />
          ) : undefined
        }
        side={enabled
          .filter((p) => p.place === 'side')
          .map((plugin) => ({ id: plugin.id, panel: <PluginPanel plugin={plugin} onOpen={setSelection} /> }))}
        main={
          selected?.kind === 'terminal' ? (
            <TerminalPane key={selected.id} sessionId={selected.id} title={selected.title} />
          ) : selected?.view === 'terminal' ? (
            // A chat in its terminal view: Claude Code itself, on the same conversation.
            <TerminalPane
              key={`${selected.id}:cli`}
              sessionId={selected.id}
              title="Conversation"
              label={`Claude Code ${selected.title}`}
              testId="panel-chat-terminal"
              actions={<ChatViewSwitch session={selected} />}
            />
          ) : undefined
        }
      />
    </AppFrame>
  );
}

/** Forgets this browser's server token; the sign-in page comes back. */
function SignOutButton() {
  const queryClient = useQueryClient();
  const signOut = () => {
    forgetToken();
    queryClient.resetQueries();
  };
  return (
    <Button variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={signOut}>
      <Icons.SignOut size={14} />
    </Button>
  );
}
