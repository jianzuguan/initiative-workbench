import { type ReactNode, useState } from 'react';
import {
  AppFrame,
  Button,
  ClaudeSignInBanner,
  ColorField,
  ConnectionStatus,
  Dialog,
  EmptyState,
  FinalAnswer,
  Icons,
  IdeaRow,
  InboxCard,
  InboxList,
  KeepMounted,
  KeyHints,
  List,
  ListItem,
  LiveDraft,
  Menu,
  Message,
  Panel,
  PluginRow,
  PrBadge,
  PromptBox,
  ResearchNote,
  ResizableGroup,
  ResizablePanel,
  ResizeHandle,
  SandboxedPage,
  Select,
  ServerRow,
  SessionPlace,
  SettingField,
  SettingGroup,
  SignInCard,
  StartChoice,
  StartChoices,
  StatusBadge,
  StatusCounts,
  StatusDot,
  Tag,
  TemplateRow,
  TerminalScreen,
  TextArea,
  TextInput,
  ThemeRoot,
  ThemeRow,
  ToolCall,
  Tooltip,
  Transcript,
  TranscriptChoice,
  Tree,
  TreeField,
  TreeRow,
  ViewSwitch,
  VoiceButton,
  WorkingOut,
} from '../index.ts';

export type Entry = { name: string; description: string; render(): ReactNode };

const noop = () => {};

function TranscriptDemo() {
  const [chosen, setChosen] = useState('polished');
  return (
    <TranscriptChoice
      versions={[
        { key: 'polished', label: 'Polished by Claude', text: 'The idea: add a dark theme to the inbox.' },
        { key: 'tidy', label: 'Tidied', text: 'So the idea is to add a dark theme for the inbox.' },
        { key: 'raw', label: 'As heard', text: 'um so the idea is to add a dark theme uh for the inbox' },
      ]}
      chosen={chosen}
      onChoose={setChosen}
      actions={
        <>
          <Button size="xs">Use this</Button>
          <Button size="xs" variant="ghost">
            Discard
          </Button>
        </>
      }
    />
  );
}

function ViewSwitchDemo() {
  const [view, setView] = useState<'chat' | 'terminal'>('chat');
  return (
    <ViewSwitch
      label="Chat or terminal"
      value={view}
      onChange={setView}
      options={[
        { value: 'chat', label: 'Chat', icon: <Icons.Message size={12} /> },
        { value: 'terminal', label: 'Terminal', icon: <Icons.Terminal size={12} /> },
      ]}
    />
  );
}

function DialogDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="xs" onClick={() => setOpen(true)}>
        Open a dialog
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title="Ideas" description="Jot it down now, review it later.">
        <TextArea size="compact" aria-label="Idea" placeholder="What's the idea?" />
      </Dialog>
    </>
  );
}

/**
 * One entry per exported component. A unit test fails if a component is exported from
 * the design system without an entry here, so the catalogue can't fall behind.
 */
export const entries: Entry[] = [
  {
    name: 'Tree',
    description:
      'The tree panel. Rows are flat; depth sets the indent, with one rainbow colour per level. Hover a row for its actions.',
    render: () => (
      <Tree label="Example tree">
        <TreeRow
          depth={0}
          icon={<Icons.Node size={14} />}
          label="Voice pipeline"
          expanded
          onToggle={noop}
          trailing={<StatusCounts counts={{ needs_input: 1, working: 2 }} />}
          actions={
            <Button variant="ghost" size="icon" aria-label="New session">
              <Icons.Plus size={14} />
            </Button>
          }
        />
        <TreeRow depth={1} icon={<Icons.Node size={14} />} label="Research" expanded={false} onToggle={noop} />
        <TreeRow
          depth={1}
          icon={<Icons.Node size={14} />}
          label="Whisper on CUDA"
          expanded
          onToggle={noop}
          trailing={<StatusCounts counts={{ needs_input: 1 }} />}
        />
        <TreeRow
          depth={2}
          icon={<StatusDot status="needs_input" />}
          label="Build whisper.cpp"
          selected
          onSelect={noop}
        />
        <TreeRow depth={2} icon={<StatusDot status="working" />} label="Benchmark models" onSelect={noop} />
        <TreeRow depth={0} icon={<Icons.Terminal size={14} />} iconHint="Terminal" label="Dev server" onSelect={noop} />
      </Tree>
    ),
  },
  {
    name: 'Menu',
    description: 'A "more actions" button that opens a short list of actions, for rows with too many to show.',
    render: () => (
      <Menu
        label="More actions for Website"
        items={[
          { label: 'New terminal', icon: <Icons.Terminal size={14} />, onSelect: noop },
          { label: 'Rename', icon: <Icons.Edit size={14} />, onSelect: noop },
          { label: 'Archive', icon: <Icons.Archive size={14} />, onSelect: noop, disabled: true },
        ]}
      />
    ),
  },
  {
    name: 'TreeRow',
    description: 'One tree row: chevron (or none for a leaf), icon, label, trailing info, hover actions.',
    render: () => (
      <Tree label="Row example">
        <TreeRow depth={0} icon={<StatusDot status="ready_for_review" />} label="A leaf session" onSelect={noop} />
      </Tree>
    ),
  },
  {
    name: 'TreeField',
    description: 'A tree row that is a text field, for renaming a node in place or typing a branch or repo.',
    render: () => (
      <Tree label="Field example">
        <TreeField depth={1} aria-label="Name for New node" defaultValue="New node" />
        <TreeField depth={1} aria-label="With an error" defaultValue="Research" error="Unknown or archived node" />
      </Tree>
    ),
  },
  {
    name: 'KeepMounted',
    description:
      'Hides what it holds without unmounting it, e.g. the prompt box while a node is picked, so a draft survives.',
    render: () => (
      <>
        <KeepMounted hidden={false}>
          <TextInput aria-label="Shown draft" defaultValue="Shown: this draft stays" />
        </KeepMounted>
        <KeepMounted hidden>
          <TextInput aria-label="Hidden draft" defaultValue="Hidden, but still mounted" />
        </KeepMounted>
      </>
    ),
  },
  {
    name: 'StartChoices',
    description: 'The large start buttons that fill the main panel when a node is picked: one per way to start.',
    render: () => (
      <StartChoices label="Start in Voice pipeline">
        <StartChoice
          icon={<Icons.NewChat size={32} />}
          label="Start a chat"
          description="A Claude agent in this node"
          onClick={noop}
        />
        <StartChoice
          icon={<Icons.Terminal size={32} />}
          label="Start a terminal"
          description="A shell in this node"
          onClick={noop}
          disabled
        />
      </StartChoices>
    ),
  },
  {
    name: 'StartChoice',
    description: 'One large start button: a big icon over a label and a line on what it starts.',
    render: () => <StartChoice icon={<Icons.Terminal size={32} />} label="Start a terminal" onClick={noop} />,
  },
  {
    name: 'StatusCounts',
    description: 'Counts of sessions that need a look under a node: needs input, failed, working, ready for review.',
    render: () => <StatusCounts counts={{ needs_input: 2, failed: 1, working: 3, ready_for_review: 1, idle: 4 }} />,
  },
  {
    name: 'TerminalScreen',
    description: 'A terminal (xterm.js) that fills its parent; output comes from a source, keystrokes go to onInput.',
    render: () => (
      <div className="h-40">
        <TerminalScreen
          label="Example terminal"
          source={{
            subscribe: (sink) => {
              sink.write('$ echo hello\r\nhello\r\n$ ');
              return () => {};
            },
          }}
          onInput={() => {}}
          onResize={() => {}}
        />
      </div>
    ),
  },
  {
    name: 'InboxCard',
    description: 'One thing waiting for you: its kind, the session (click to open it), what it needs, and actions.',
    render: () => (
      <InboxList>
        <InboxCard
          type="permission"
          session="Fix Safari export"
          summary="Bash: pnpm test"
          selected
          actions={
            <>
              <Button variant="primary" size="xs">
                Allow
              </Button>
              <Button size="xs">Deny</Button>
            </>
          }
          onOpen={() => {}}
        />
        <InboxCard
          type="question"
          session="Plan the inbox"
          summary="Which database?"
          actions={<Button size="xs">SQLite</Button>}
          onOpen={() => {}}
        />
        <InboxCard
          type="error"
          session="Nightly"
          summary="Rate limited"
          actions={<Button size="xs">Done</Button>}
          onOpen={() => {}}
        />
        <InboxCard
          type="review"
          session="Tree drag"
          summary="Finished, ready for review"
          actions={<Button size="xs">Done</Button>}
          onOpen={() => {}}
          snoozedNote="until 14:00"
        />
      </InboxList>
    ),
  },
  {
    name: 'InboxList',
    description: 'A scrolling column of inbox cards (see InboxCard).',
    render: () => (
      <InboxList>
        <InboxCard type="review" session="Session" summary="Finished" actions={null} onOpen={() => {}} />
      </InboxList>
    ),
  },
  {
    name: 'ResearchNote',
    description: 'What a side session found out about an inbox item, or that it is still looking. Click to open it.',
    render: () => (
      <span className="flex flex-col gap-2">
        <ResearchNote title="Research: Bash: rm -rf build" state="working" answer={null} onOpen={() => {}} />
        <ResearchNote title="Research: Bash: rm -rf build" state="stopped" answer={null} onOpen={() => {}} />
        <ResearchNote
          title="Research: Bash: rm -rf build"
          state="answered"
          answer={'It deletes the **build** folder, which `pnpm build` recreates. Safe to allow.'}
          onOpen={() => {}}
        />
      </span>
    ),
  },
  {
    name: 'KeyHints',
    description: 'A quiet line of keyboard shortcuts, such as the ones under the inbox.',
    render: () => (
      <KeyHints
        keys={[
          ['j / k', 'next / previous'],
          ['Enter', 'open'],
        ]}
      />
    ),
  },
  {
    name: 'Tag',
    description: 'A small, quiet label beside a tree row, such as "aside" on a temporary branch.',
    render: () => <Tag>aside</Tag>,
  },
  {
    name: 'SessionPlace',
    description:
      'Where a session works, shown under the prompt box: Claude session id, folder (cut from the start) and git branch.',
    render: () => (
      <span className="flex flex-col gap-2">
        <SessionPlace
          sessionId="8f3c2a91-5d7e-4b0a-9c1f-2e6d4a7b8c90"
          folder="/home/zo/.local/share/initiative-workbench/worktrees/initiative-workbench-1a2b3c4d/feature/chat-header"
          branch="feature/chat-header"
        />
        <SessionPlace sessionId={null} folder="/home/zo/projects/app" branch="detached at 1a2b3c4" />
        <SessionPlace sessionId={null} folder="/home/zo/notes" branch={null} />
      </span>
    ),
  },
  {
    name: 'PrBadge',
    description: 'A branch\'s PR number and state, linking to GitHub; "no PR" until there is one.',
    render: () => (
      <span className="flex flex-wrap gap-2">
        <PrBadge number={null} url={null} state={null} />
        {(['draft', 'open', 'review_requested', 'approved', 'changes_requested', 'merged', 'closed'] as const).map(
          (state, i) => (
            <PrBadge key={state} number={40 + i} url="https://github.com" state={state} />
          ),
        )}
      </span>
    ),
  },
  {
    name: 'Select',
    description: 'A compact native dropdown, for picking one of a few things (e.g. a repo).',
    render: () => (
      <Select
        aria-label="Repo"
        options={[
          { value: 'a', label: 'initiative-workbench' },
          { value: 'b', label: 'dotfiles' },
        ]}
      />
    ),
  },
  {
    name: 'ServerRow',
    description: 'One workbench server in the switcher: name, address, a mark on the one you are using, and actions.',
    render: () => (
      <>
        <ServerRow name="This server" url="http://127.0.0.1:4317" current />
        <ServerRow
          name="Laptop"
          url="http://laptop.tail1234.ts.net:4317"
          actions={
            <Button size="xs" variant="ghost">
              <Icons.OpenElsewhere size={12} />
              Open
            </Button>
          }
        />
      </>
    ),
  },
  {
    name: 'ClaudeSignInBanner',
    description:
      "The strip under the top bar while Claude isn't signed in. Signing in runs Claude Code's own sign-in: it shows the link, takes the code claude.ai shows, and says why a try failed.",
    render: () => (
      <span className="flex flex-col gap-2">
        <ClaudeSignInBanner state="signed-out" onSignIn={noop} />
        <ClaudeSignInBanner state="waiting" url={null} onCancel={noop} />
        <ClaudeSignInBanner state="waiting" url="https://claude.ai/oauth/authorize" onCode={noop} onCancel={noop} />
        <ClaudeSignInBanner
          state="failed"
          error="Couldn't log in: That code wasn't accepted. Sign in again to get a new code."
          onSignIn={noop}
          onCancel={noop}
        />
        <ClaudeSignInBanner
          state="signed-out"
          note='Set ANTHROPIC_API_KEY in the env file, or set "authMode": "oauth" in config.json to sign in with your Claude account.'
        />
      </span>
    ),
  },
  {
    name: 'SignInCard',
    description:
      'The whole page when the server needs its token. Holds the form fields and buttons, and shows why the last try failed.',
    render: () => (
      <SignInCard server="laptop.tail1234.ts.net:4317" problem="That token didn't work" onSubmit={() => {}}>
        <TextInput aria-label="Server token" type="password" placeholder="Server token" />
        <Button variant="primary" type="submit">
          <Icons.SignIn size={14} />
          Sign in
        </Button>
      </SignInCard>
    ),
  },
  {
    name: 'TextInput',
    description: 'shadcn/ui Input, one line. For naming things in place.',
    render: () => <TextInput aria-label="Example" placeholder="New initiative name" />,
  },
  {
    name: 'Button',
    description:
      'shadcn/ui Button. `primary` for the main action, `danger` for stop/delete, `ghost` for quiet actions; sizes sm, xs, icon. A button with an `aria-label` (or `title`) shows it as a hover hint.',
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
    name: 'Tooltip',
    description:
      'Radix Tooltip: a short hint when the pointer rests on something or focus reaches it. Icon buttons, the tree’s icons and the status dot use it.',
    render: () => (
      <Tooltip hint="Node">
        <Icons.Node size={14} />
      </Tooltip>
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
      'Wraps the app: loads theme.css (Tailwind 4 + shadcn/ui neutral palette, light and dark) and sets background and type.',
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
    name: 'ViewSwitch',
    description:
      'Switches between ways of showing the same thing, in a panel’s title bar: a chat as the workbench’s chat or as Claude Code in a terminal.',
    render: () => (
      <div style={{ height: 120 }}>
        <Panel title="Conversation" actions={<ViewSwitchDemo />}>
          <EmptyState>Both views show one conversation.</EmptyState>
        </Panel>
      </div>
    ),
  },
  {
    name: 'PromptBox',
    description:
      "The composer, drawn like Orca's: a rounded card with a borderless field that grows with its text, and a bar under it ending in a round send button (Stop while a turn runs and the box is empty).",
    render: () => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ height: 150 }}>
          <PromptBox
            start={
              <>
                <Button size="xs" variant="ghost">
                  <Icons.Template size={12} />
                  Wrap up
                </Button>
                <Button size="xs" variant="ghost">
                  <Icons.Template size={12} />
                  Review
                </Button>
              </>
            }
            end={
              <>
                <VoiceButton state="idle" onClick={noop} />
                <PromptBox.Action action="send" disabled />
              </>
            }
          >
            <PromptBox.Input aria-label="Prompt example" placeholder="Message (Ctrl+Enter to send)" />
          </PromptBox>
        </div>
        <div style={{ height: 180 }}>
          <PromptBox
            end={<PromptBox.Action action="stop" />}
            below={
              <SessionPlace sessionId="8f3c2a91-5d7e-4b0a-9c1f-2e6d4a7b8c90" folder="/home/zo/code/app" branch="main" />
            }
          >
            <PromptBox.Input aria-label="Running example" defaultValue="Something to send next" />
          </PromptBox>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <PromptBox.Action action="send" />
          <PromptBox.Action action="send" busy />
          <PromptBox.Action action="send" disabled />
          <PromptBox.Action action="stop" />
        </div>
      </div>
    ),
  },
  {
    name: 'SettingField',
    description: 'One setting in the Settings dialog: label, hint, the control with its buttons, and a problem if any.',
    render: () => (
      <SettingField
        label="Terminal start folder"
        hint="New terminals open here. Leave it empty for your home folder (/home/you)."
        error="There is no folder at /home/you/nope"
        actions={
          <Button size="xs" variant="primary">
            Save
          </Button>
        }
      >
        {(id) => <TextInput id={id} placeholder="/home/you" defaultValue="/home/you/nope" />}
      </SettingField>
    ),
  },
  {
    name: 'SettingGroup',
    description: 'Several related settings under one label and hint, such as Plugins.',
    render: () => (
      <SettingGroup label="Plugins" hint="Extra panels, read from your plugins folder.">
        <EmptyState>No plugins in that folder yet.</EmptyState>
      </SettingGroup>
    ),
  },
  {
    name: 'PluginRow',
    description: 'One plugin in Settings: what it is, where its panel shows, a switch, and why it cannot run if so.',
    render: () => (
      <>
        <PluginRow
          name="Status board"
          description="Every chat, grouped by what it needs."
          place="main"
          enabled
          onEnabledChange={noop}
        />
        <PluginRow name="Clock" description="" place="side" enabled={false} onEnabledChange={noop} />
        <PluginRow
          name="half-done"
          description=""
          place="side"
          enabled={false}
          disabled
          problem="It has no index.html"
          onEnabledChange={noop}
        />
      </>
    ),
  },
  {
    name: 'SandboxedPage',
    description: "A plugin's own page inside a panel. It can't reach the app except by messages.",
    render: () => (
      <Panel title="Status board">
        <SandboxedPage title="Example page" page="<p style='color: gray'>Drawn by a plugin.</p>" />
      </Panel>
    ),
  },
  {
    name: 'ColorField',
    description: 'One colour of a theme: a picker, its hex code, and "Automatic" to work it out from the others.',
    render: () => (
      <>
        <ColorField label="Background" value="#1b1430" automatic="#0a0a0a" onChange={() => {}} />
        <ColorField label="Main buttons" value="#ff7ad9" automatic="#fafafa" onChange={() => {}} onClear={() => {}} />
        <ColorField label="Borders" value={undefined} automatic="#3b344f" onChange={() => {}} onClear={() => {}} />
      </>
    ),
  },
  {
    name: 'ThemeRow',
    description: 'One custom theme in Settings: a strip of its colours, its name, its mode and actions.',
    render: () => (
      <ThemeRow
        title="Midnight"
        detail="Dark"
        colors={['#1b1430', '#251e39', '#ff7ad9', '#e8e0ff']}
        actions={
          <Button size="xs" variant="ghost" aria-label="Edit Midnight">
            <Icons.Edit size={12} />
          </Button>
        }
      />
    ),
  },
  {
    name: 'TemplateRow',
    description: 'One prompt template in the editor: its label, the text it inserts (up to three lines) and actions.',
    render: () => (
      <TemplateRow
        label="Wrap up"
        text="Wrap up: make sure everything is committed and the tests pass, then summarise what changed."
        actions={
          <Button size="xs" variant="ghost" aria-label="Edit Wrap up">
            <Icons.Edit size={12} />
          </Button>
        }
      />
    ),
  },
  {
    name: 'EmptyState',
    description: 'Muted text when a panel has nothing to show.',
    render: () => <EmptyState>Nothing here yet.</EmptyState>,
  },
  {
    name: 'TextArea',
    description: 'Multi-line input, for forms and cards (the composer uses PromptBox).',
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
    name: 'Dialog',
    description: 'A centred pop-up over the workbench, such as quick idea capture. Escape or the cross closes it.',
    render: () => <DialogDemo />,
  },
  {
    name: 'VoiceButton',
    description: 'The microphone: record, stop (pulsing red while it records), then busy while it transcribes.',
    render: () => (
      <span className="flex gap-2">
        <VoiceButton state="idle" onClick={noop} />
        <VoiceButton state="recording" onClick={noop} />
        <VoiceButton state="transcribing" onClick={noop} />
      </span>
    ),
  },
  {
    name: 'TranscriptChoice',
    description:
      'What you said, tidied and as heard: pick one, then use it. Using it only fills the box; you still send it yourself.',
    render: () => <TranscriptDemo />,
  },
  {
    name: 'IdeaRow',
    description:
      'One captured idea: its text, when, a note (spoken, picked up…) and review actions. Dimmed once reviewed.',
    render: () => (
      <span className="flex flex-col gap-2">
        <IdeaRow
          text="Try a dark theme for the inbox"
          when="16 Dec, 13:40"
          actions={<Button size="xs">Pick up</Button>}
        />
        <IdeaRow
          text="Group ideas by initiative"
          when="15 Dec, 09:12"
          note="spoken · discarded"
          dimmed
          actions={null}
        />
      </span>
    ),
  },
  {
    name: 'AppFrame',
    description: 'Full-window column with a slim bar on top: status on the left, actions (such as Ideas) on the right.',
    render: () => (
      <div style={{ height: 90, overflow: 'hidden' }}>
        <AppFrame
          status={<ConnectionStatus connected />}
          actions={
            <Button size="xs" variant="ghost">
              <Icons.Idea size={12} />
              Ideas (2)
            </Button>
          }
        >
          <Panel title="Workbench goes here">
            <EmptyState>AppFrame fills the window (shown clipped here).</EmptyState>
          </Panel>
        </AppFrame>
      </div>
    ),
  },
  {
    name: 'FinalAnswer',
    description:
      'The answer to a turn: a highlighted card, rendered as Markdown (GFM). Optional actions (Fork from here) sit under it.',
    render: () => (
      <>
        <FinalAnswer
          markdown={
            '## Summary\n\nDone. I changed **two files**:\n\n- `src/a.ts`: the fix\n- `test/a.test.ts`: a test\n\n1. first step\n2. second step\n\n> a quoted note\n\n| check | result |\n| --- | --- |\n| verify | passed |\n\n```ts\nexport const answer = 42;\n```'
          }
        />
        <FinalAnswer
          markdown="The tests pass now."
          actions={
            <Button variant="ghost" size="xs">
              <Icons.Fork size={12} /> Fork from here
            </Button>
          }
        />
      </>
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
