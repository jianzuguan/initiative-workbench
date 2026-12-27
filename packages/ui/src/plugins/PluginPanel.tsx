import { type Plugin, PluginRequest } from '@iw/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { api } from '../api/http.ts';
import { EmptyState, Panel, readTheme, SandboxedPage, watchTheme } from '../design-system/index.ts';
import { findNode } from '../tree/rows.ts';
import { pluginDocument, pluginInbox, pluginNodes } from './bridge.ts';
import runtime from './runtime.js?raw';

/** A plugin's panel. Its page is read again when the window regains focus, so an edited plugin reloads by itself. */
export function PluginPanel({ plugin, onOpen }: { plugin: Plugin; onOpen(nodeId: string): void }) {
  const page = useQuery({ queryKey: ['plugin-page', plugin.id], queryFn: () => api.pluginPage(plugin.id) });
  return (
    <Panel title={plugin.name} testId={`plugin-${plugin.id}`}>
      {page.data ? (
        <PluginFrame name={plugin.name} html={page.data.html} onOpen={onOpen} />
      ) : (
        <EmptyState>{page.error ? `Couldn't load this plugin: ${page.error.message}` : 'Loading…'}</EmptyState>
      )}
    </Panel>
  );
}

function PluginFrame({ name, html, onOpen }: { name: string; html: string; onOpen(nodeId: string): void }) {
  const queryClient = useQueryClient();
  const frame = useRef<HTMLIFrameElement>(null);
  const tree = useQuery({ queryKey: ['tree'], queryFn: api.tree });
  const inbox = useQuery({ queryKey: ['inbox'], queryFn: api.inbox });
  // Built once per version of the plugin; later theme changes are sent to the running page instead of reloading it.
  const page = useMemo(() => pluginDocument(html, runtime, readTheme()), [html]);
  const latest = useRef(onOpen);
  latest.current = onOpen;

  useEffect(() => {
    // Cached until the server says it changed, so asking often is cheap.
    const currentTree = () => queryClient.fetchQuery({ queryKey: ['tree'], queryFn: api.tree, staleTime: Infinity });
    const currentInbox = () => queryClient.fetchQuery({ queryKey: ['inbox'], queryFn: api.inbox, staleTime: Infinity });
    const answer = async (request: PluginRequest) => {
      if (request.method === 'nodes') return pluginNodes(await currentTree());
      if (request.method === 'inbox') return pluginInbox(await currentInbox());
      if (!findNode(await currentTree(), request.nodeId)) throw new Error('No such node');
      latest.current(request.nodeId);
    };
    const onMessage = async (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const request = PluginRequest.safeParse(event.data);
      if (!request.success) return;
      const { requestId } = request.data;
      const reply = await answer(request.data).then(
        (result) => ({ type: 'reply', requestId, result }),
        (error: Error) => ({ type: 'reply', requestId, error: error.message }),
      );
      send(frame.current, reply);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [queryClient]);

  // Sent again once loaded, in case the theme changed in between: a page that is still loading hears nothing.
  const sendTheme = (theme: Record<string, string>) => send(frame.current, { type: 'theme', theme });
  // biome-ignore lint/correctness/useExhaustiveDependencies: it only reads the ref.
  useEffect(() => watchTheme(sendTheme), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: new data is what a change is.
  useEffect(() => send(frame.current, { type: 'change' }), [tree.data, inbox.data]);

  return <SandboxedPage ref={frame} title={name} page={page} onLoad={() => sendTheme(readTheme())} />;
}

/** A sandboxed page has no origin to name, so '*' is the only target; it goes to that one frame. */
function send(frame: HTMLIFrameElement | null, message: object): void {
  frame?.contentWindow?.postMessage(message, '*');
}
