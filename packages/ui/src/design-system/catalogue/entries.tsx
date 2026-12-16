import type { ReactNode } from 'react';
import {
  AppFrame,
  Button,
  ConnectionStatus,
  EmptyState,
  FinalAnswer,
  Icons,
  List,
  ListItem,
  LiveDraft,
  Message,
  Panel,
  ResizableGroup,
  ResizablePanel,
  ResizeHandle,
  StatusBadge,
  StatusDot,
  TextArea,
  ThemeRoot,
  ToolCall,
  Transcript,
  WorkingOut,
} from '../index.ts';

export type Entry = { name: string; description: string; render(): ReactNode };

const noop = () => {};

/**
 * One entry per exported component. A unit test fails if a component is exported from
 * the design system without an entry here, so the catalogue can't fall behind.
 */
export const entries: Entry[] = [
  {
    name: 'Button',
    description:
      'shadcn/ui Button. `primary` for the main action, `danger` for stop/delete, `ghost` for quiet actions; sizes sm, xs, icon.',
    render: () => (
      <>
        <Button>Default</Button>{' '}
        <Button variant="primary">
          <Icons.Send size={14} />
          Primary
        </Button>{' '}
        <Button variant="danger">
          <Icons.Stop size={12} />
          Danger
        </Button>{' '}
        <Button variant="ghost">Ghost</Button> <Button size="xs">Extra small</Button>{' '}
        <Button size="icon" aria-label="Voice">
          <Icons.Mic />
        </Button>{' '}
        <Button disabled>Disabled</Button>
      </>
    ),
  },
  {
    name: 'StatusDot',
    description: 'Session status, used in the tree and overview.',
    render: () => (
      <>
        {(['idle', 'working', 'needs_input', 'ready_for_review', 'done', 'failed', 'stopped'] as const).map((s) => (
          <span key={s} style={{ marginRight: 12 }}>
            <StatusDot status={s} /> {s}
          </span>
        ))}
      </>
    ),
  },
  {
    name: 'StatusBadge',
    description: 'Labelled status, for headers and feature rows.',
    render: () => (
      <>
        {(['idle', 'working', 'needs_input', 'ready_for_review', 'done', 'failed', 'stopped'] as const).map((s) => (
          <span key={s} style={{ marginRight: 8 }}>
            <StatusBadge status={s} />
          </span>
        ))}
      </>
    ),
  },
  {
    name: 'Icons',
    description: 'Lucide icons the app uses, under our names. Size with `size`; they take the text colour.',
    render: () => (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
        {Object.entries(Icons).map(([name, Icon]) => (
          <span
            key={name}
            style={{
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 4,
              width: 72,
              fontSize: 11,
            }}
          >
            <Icon size={20} />
            {name}
          </span>
        ))}
      </div>
    ),
  },
  {
    name: 'ThemeRoot',
    description:
      'Wraps the app: loads theme.css (Tailwind 4 + shadcn/ui neutral dark palette) and sets background and type.',
    render: () => (
      <ThemeRoot>
        <EmptyState>A nested ThemeRoot. The whole catalogue (and the app) is rendered inside one.</EmptyState>
      </ThemeRoot>
    ),
  },
  {
    name: 'List',
    description: 'Container for ListItems; scrolls.',
    render: () => (
      <List>
        <ListItem onClick={noop}>A list</ListItem>
      </List>
    ),
  },
  {
    name: 'ListItem',
    description: 'Selectable row in a list or tree.',
    render: () => (
      <List>
        <ListItem onClick={noop}>
          <StatusDot status="working" /> Working session
        </ListItem>
        <ListItem selected onClick={noop}>
          <StatusDot status="ready_for_review" /> Selected session
        </ListItem>
      </List>
    ),
  },
  {
    name: 'Panel',
    description: 'Every workbench panel: a surface with an optional title bar and actions.',
    render: () => (
      <div style={{ height: 120 }}>
        <Panel title="Sessions" actions={<Button>New</Button>}>
          <EmptyState>Panel body</EmptyState>
        </Panel>
      </div>
    ),
  },
  {
    name: 'Panel (row)',
    description: 'Panel with `row`: padded horizontal layout, used by the composer.',
    render: () => (
      <div style={{ height: 70 }}>
        <Panel row>
          <TextArea aria-label="Row example" placeholder="Message" />
          <Button variant="primary">Send</Button>
        </Panel>
      </div>
    ),
  },
  {
    name: 'EmptyState',
    description: 'Muted text when a panel has nothing to show.',
    render: () => <EmptyState>Nothing here yet.</EmptyState>,
  },
  {
    name: 'TextArea',
    description: 'Multi-line input (the composer).',
    render: () => (
      <div style={{ display: 'flex', height: 60 }}>
        <TextArea aria-label="Example" placeholder="Message (Ctrl+Enter to send)" />
      </div>
    ),
  },
  {
    name: 'Transcript',
    description: 'Scrolling column of Messages.',
    render: () => (
      <Transcript>
        <Message kind="user">A transcript</Message>
      </Transcript>
    ),
  },
  {
    name: 'Message',
    description: 'One transcript line: user, assistant, tool or notice.',
    render: () => (
      <Transcript>
        <Message kind="user">Can you tidy the config loader?</Message>
        <Message kind="assistant">Let me look at it first.</Message>
        <Message kind="tool">Read {'{"path":"config.ts"}'}</Message>
        <Message kind="notice">Turn ended: error</Message>
      </Transcript>
    ),
  },
  {
    name: 'LiveDraft',
    description: 'What Claude is typing right now. The finished message replaces it.',
    render: () => (
      <Transcript>
        <LiveDraft text="I'll start with the config loader, then" />
      </Transcript>
    ),
  },
  {
    name: 'ConnectionStatus',
    description: 'Server connection indicator.',
    render: () => (
      <>
        <ConnectionStatus connected /> <ConnectionStatus connected={false} />
      </>
    ),
  },
  {
    name: 'ResizableGroup',
    description: 'Resizable panels; sizes persist per group id. Used with ResizablePanel and ResizeHandle.',
    render: () => (
      <div style={{ height: 100, display: 'flex' }}>
        <ResizableGroup id="catalogue-demo" orientation="horizontal">
          <ResizablePanel id="a" minSize="20">
            <Panel title="Left">
              <EmptyState>Drag the handle</EmptyState>
            </Panel>
          </ResizablePanel>
          <ResizeHandle />
          <ResizablePanel id="b" minSize="20">
            <Panel title="Right">
              <EmptyState>→</EmptyState>
            </Panel>
          </ResizablePanel>
        </ResizableGroup>
      </div>
    ),
  },
  {
    name: 'ResizablePanel',
    description: 'A panel inside a ResizableGroup.',
    render: () => <EmptyState>See ResizableGroup.</EmptyState>,
  },
  {
    name: 'ResizeHandle',
    description: 'Drag handle between ResizablePanels.',
    render: () => <EmptyState>See ResizableGroup.</EmptyState>,
  },
  {
    name: 'AppFrame',
    description: 'Full-window column with a status bar on top.',
    render: () => (
      <div style={{ height: 90, overflow: 'hidden' }}>
        <AppFrame status={<ConnectionStatus connected />}>
          <Panel title="Workbench goes here">
            <EmptyState>AppFrame fills the window (shown clipped here).</EmptyState>
          </Panel>
        </AppFrame>
      </div>
    ),
  },
  {
    name: 'FinalAnswer',
    description: 'The answer to a turn: a highlighted card, rendered as Markdown (GFM).',
    render: () => (
      <FinalAnswer
        markdown={
          '## Summary\n\nDone. I changed **two files**:\n\n- `src/a.ts`: the fix\n- `test/a.test.ts`: a test\n\n1. first step\n2. second step\n\n> a quoted note\n\n| check | result |\n| --- | --- |\n| verify | passed |\n\n```ts\nexport const answer = 42;\n```'
        }
      />
    ),
  },
  {
    name: 'WorkingOut',
    description: 'Folded working-out between a prompt and its answer. Collapsed by default; click to expand.',
    render: () => (
      <>
        <WorkingOut summary="Worked for 3.2s · 2 tool calls · 1 message">
          <Message kind="assistant">Let me look at the file.</Message>
        </WorkingOut>
        <WorkingOut summary="Worked for 1.4s · 1 tool call · 1 message" defaultOpen>
          <Message kind="assistant">Let me echo that back.</Message>
          <ToolCall name="Echo" input={'{"text":"hello"}'} result="hello" />
        </WorkingOut>
        <WorkingOut summary="Working… · 1 tool call" running>
          <ToolCall name="Bash" input={'{"command":"pnpm test"}'} />
        </WorkingOut>
      </>
    ),
  },
  {
    name: 'ToolCall',
    description: 'A tool call inside the working-out: running, finished, or failed.',
    render: () => (
      <>
        <ToolCall name="Bash" input={'{"command":"pnpm test"}'} />
        <ToolCall name="Read" input={'{"file_path":"src/a.ts"}'} result="export const a = 1;" />
        <ToolCall name="Edit" input={'{"file_path":"src/b.ts"}'} result="File not found" isError />
      </>
    ),
  },
];
