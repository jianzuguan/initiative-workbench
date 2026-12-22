import type { Repo } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';
import {
  Button,
  type DropPosition,
  EmptyState,
  Icons,
  Menu,
  type MenuItem,
  Panel,
  PrBadge,
  type RowDrag,
  Select,
  StatusCounts,
  StatusDot,
  Tag,
  Tree,
  TreeField,
  TreeRow,
} from '../design-system/index.ts';
import { CloseWorkspaceDialog } from '../workspace/CloseWorkspaceDialog.tsx';
import { placeholderName } from './placeholder.ts';
import { collapseOthers, dropMove, type Row, toRows } from './rows.ts';

type Props = { selectedId: string | undefined; onSelect(id: string): void };

/**
 * What still needs typing before it can be added: a repo (at the top) or a git branch under a node.
 * Nodes don't: they are created at once with a placeholder name.
 */
type Adding = { kind: 'repo' } | { kind: 'branch'; under: Row };

const placeholder: Record<Adding['kind'], string> = {
  repo: 'Repo folder, e.g. /home/me/code/app',
  branch: 'Branch name',
};

/** Where a new chat or terminal goes: under a node or session, or (no parent) in Unsorted. */
type NewSession = { parentId?: string; kind?: 'terminal' };

const STORAGE_KEY = 'iw-tree-collapsed';

/** The tree panel, the left column's top half: nodes, chats and terminals nested in each other, plus Unsorted. */
export function TreePanel({ selectedId, onSelect }: Props) {
  const queryClient = useQueryClient();
  const tree = useQuery({ queryKey: ['tree'], queryFn: api.tree });
  const repos = useQuery({ queryKey: ['repos'], queryFn: api.repos });
  const [collapsed, setCollapsed] = useCollapsed();
  const [adding, setAdding] = useState<Adding>();
  // The key of the row being renamed in place, e.g. a node just created with its placeholder name.
  const [renaming, setRenaming] = useState<string>();
  const [dragging, setDragging] = useState<string>();
  const rows = useMemo(() => (tree.data ? toRows(tree.data, collapsed) : []), [tree.data, collapsed]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tree'] });
  const newSession = useMutation({
    mutationFn: (placement: NewSession) =>
      api.createSession({
        title: `${placement.kind === 'terminal' ? 'Terminal' : 'Chat'} ${new Date().toLocaleTimeString()}`,
        ...placement,
      }),
    onSuccess: (session) => {
      upsertSession(queryClient, session);
      refresh();
      onSelect(session.id);
    },
  });
  const create = useMutation({
    mutationFn: async ({ what, name, repoId }: { what: Adding; name: string; repoId?: string }) => {
      if (what.kind === 'repo') return api.createRepo({ path: name });
      if (!repoId) throw new Error('Add a repo first (the folder button at the top).');
      return api.createWorkItem({ nodeId: what.under.id, repoId, branch: name });
    },
    onSuccess: (_, { what }) => {
      setAdding(undefined);
      refresh();
      if (what.kind === 'repo') queryClient.invalidateQueries({ queryKey: ['repos'] });
    },
  });
  // Creates the node at once with a placeholder name, then opens that name for renaming.
  const createNode = useMutation({
    mutationFn: (under?: Row) => {
      const parentKey = under?.key ?? null;
      const siblings = rows.filter((r) => r.kind === 'node' && r.parentKey === parentKey).map((r) => r.label);
      return api.createNode({ name: placeholderName(siblings), ...(under ? { parentId: under.id } : {}) });
    },
    onSuccess: (node) => {
      setRenaming(`node:${node.id}`);
      refresh();
    },
  });
  const rename = useMutation({
    mutationFn: ({ row, name }: { row: Row; name: string }) => api.updateNode(row.id, { name }),
    onSuccess: () => setRenaming(undefined),
    onSettled: refresh,
  });
  const toTerminal = useMutation({
    mutationFn: (row: Row) => api.nodeToTerminal(row.id),
    onSuccess: (session) => {
      upsertSession(queryClient, session);
      onSelect(session.id);
    },
    onSettled: refresh,
  });
  // Archiving only the terminal leaves the node, plain again, with everything under it.
  const toNode = useMutation({
    mutationFn: (terminalId: string) => api.archiveSession(terminalId),
    onSuccess: (sessions) => {
      for (const session of sessions) upsertSession(queryClient, session);
    },
    onSettled: refresh,
  });
  const archiveNode = useMutation({ mutationFn: api.archiveNode, onSettled: refresh });
  const workItem = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: 'refresh' | 'remove' | 'worktree' }) => {
      if (action === 'refresh') await api.refreshWorkItem(id);
      else if (action === 'worktree') await api.createWorktree(id);
      else await api.deleteWorkItem(id);
    },
    onSettled: refresh,
  });
  // The work item whose workspace the close dialog is open for.
  const [closing, setClosing] = useState<{ worktreeId: string; label: string }>();

  const sessionAction = useMutation({
    mutationFn: ({ row, action }: { row: Row; action: SessionAction }) =>
      action === 'archive'
        ? api.archiveSession(row.id)
        : action === 'keep'
          ? api.keepSession(row.id).then((s) => [s])
          : api.branchSession(row.id, { temporary: action === 'aside' }).then((s) => [s]),
    onSuccess: (sessions, { action }) => {
      for (const session of sessions) upsertSession(queryClient, session);
      const [first] = sessions;
      if ((action === 'branch' || action === 'aside') && first) onSelect(first.id);
    },
    onSettled: refresh,
  });

  const move = useMutation({
    mutationFn: api.move,
    onSettled: refresh,
  });
  const dragFor = (row: Row): RowDrag => ({
    ...(row.kind === 'unsorted' ? {} : { onStart: () => setDragging(row.key) }),
    onEnd: () => setDragging(undefined),
    accepts: accepts(row),
    onDrop: dropOn(row),
  });
  function accepts(row: Row) {
    return (position: DropPosition) => !!(tree.data && dragging && dropMove(tree.data, dragging, row.key, position));
  }
  function dropOn(row: Row) {
    return (position: DropPosition) => {
      const request = tree.data && dragging && dropMove(tree.data, dragging, row.key, position);
      setDragging(undefined);
      if (request) move.mutate(request);
    };
  }

  const toggle = (key: string) =>
    setCollapsed((all) => {
      const next = new Set(all);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const expand = (key: string) => setCollapsed((all) => new Set([...all].filter((k) => k !== key)));
  const startAdding = (what: Adding) => {
    create.reset();
    if ('under' in what) expand(what.under.key);
    setAdding(what);
  };
  const addNode = (under?: Row) => {
    if (createNode.isPending) return;
    if (under) expand(under.key);
    createNode.mutate(under);
  };
  const startRenaming = (row: Row) => {
    rename.reset();
    setRenaming(row.key);
  };
  const nameField = (what: Adding, depth: number) => (
    <NameField
      key="adding"
      depth={depth}
      placeholder={placeholder[what.kind]}
      repos={what.kind === 'branch' ? (repos.data ?? []) : undefined}
      busy={create.isPending}
      error={create.error?.message}
      onCancel={() => {
        create.reset();
        setAdding(undefined);
      }}
      onSubmit={(name, repoId) => {
        if (!create.isPending) create.mutate({ what, name, repoId });
      }}
    />
  );
  const addSession = (placement: NewSession, under?: Row) => {
    if (newSession.isPending) return;
    if (under) expand(under.key);
    newSession.mutate(placement);
  };

  return (
    <Panel
      title="Tree"
      testId="panel-tree"
      actions={
        <span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="New node"
            disabled={createNode.isPending}
            onClick={() => addNode()}
          >
            <Icons.NewNode size={14} />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Add repo" onClick={() => startAdding({ kind: 'repo' })}>
            <Icons.AddRepo size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="New chat"
            disabled={newSession.isPending}
            onClick={() => addSession({})}
          >
            <Icons.Plus size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="New terminal"
            disabled={newSession.isPending}
            onClick={() => addSession({ kind: 'terminal' })}
          >
            <Icons.Terminal size={14} />
          </Button>
        </span>
      }
    >
      <Tree label="Tree">
        {adding && !('under' in adding) && nameField(adding, 0)}
        {rows.flatMap((row): ReactNode[] => {
          if (row.key === renaming) {
            return [
              <RenameField
                key={row.key}
                depth={row.depth}
                name={row.label}
                busy={rename.isPending}
                error={rename.error?.message}
                onSubmit={(name) => {
                  if (name === row.label) setRenaming(undefined);
                  else if (!rename.isPending) rename.mutate({ row, name });
                }}
                onCancel={() => {
                  rename.reset();
                  setRenaming(undefined);
                }}
              />,
            ];
          }
          const out: ReactNode[] = [
            <TreeRow
              key={row.key}
              depth={row.depth}
              label={row.label}
              icon={icon(row)}
              iconHint={iconHint(row)}
              expanded={row.expanded}
              onToggle={() => toggle(row.key)}
              selected={!!row.opens && row.opens === selectedId}
              onSelect={row.opens ? () => row.opens && onSelect(row.opens) : undefined}
              muted={row.kind === 'unsorted'}
              drag={dragFor(row)}
              trailing={trailing(row)}
              actions={
                row.kind === 'workItem' ? (
                  <WorkItemActions
                    row={row}
                    busy={workItem.isPending}
                    onAction={(action) =>
                      action === 'close' && row.worktreeId
                        ? setClosing({ worktreeId: row.worktreeId, label: row.label })
                        : action !== 'close' && workItem.mutate({ id: row.id, action })
                    }
                  />
                ) : (
                  <>
                    {row.kind === 'session' && (
                      <SessionActions
                        row={row}
                        busy={sessionAction.isPending}
                        onAction={(action) => sessionAction.mutate({ row, action })}
                      />
                    )}
                    <RowActions
                      row={row}
                      busy={
                        newSession.isPending ||
                        createNode.isPending ||
                        archiveNode.isPending ||
                        toTerminal.isPending ||
                        toNode.isPending ||
                        sessionAction.isPending
                      }
                      onNode={() => addNode(row)}
                      onChat={(kind) =>
                        addSession({ ...(row.kind === 'unsorted' ? {} : { parentId: row.id }), kind }, row)
                      }
                      onAddBranch={() => startAdding({ kind: 'branch', under: row })}
                      onRename={() => startRenaming(row)}
                      onArchive={() =>
                        row.kind === 'session'
                          ? sessionAction.mutate({ row, action: 'archive' })
                          : archiveNode.mutate(row.id)
                      }
                      onConvert={() => (row.opens ? toNode.mutate(row.opens) : toTerminal.mutate(row))}
                      onCollapseOthers={() => tree.data && setCollapsed(collapseOthers(tree.data, row.key, collapsed))}
                    />
                  </>
                )
              }
            />,
          ];
          if (adding && 'under' in adding && adding.under.key === row.key) {
            out.push(nameField(adding, row.depth + 1));
          }
          return out;
        })}
      </Tree>
      {createNode.error && <EmptyState>Couldn't add that: {createNode.error.message}</EmptyState>}
      {newSession.error && <EmptyState>Couldn't start a session: {newSession.error.message}</EmptyState>}
      {toTerminal.error && <EmptyState>Couldn't turn that into a terminal: {toTerminal.error.message}</EmptyState>}
      {toNode.error && <EmptyState>Couldn't turn that back into a node: {toNode.error.message}</EmptyState>}
      {move.error && <EmptyState>Couldn't move that: {move.error.message}</EmptyState>}
      {workItem.error && <EmptyState>Couldn't update that branch: {workItem.error.message}</EmptyState>}
      {closing && (
        <CloseWorkspaceDialog
          worktreeId={closing.worktreeId}
          label={closing.label}
          onClose={() => setClosing(undefined)}
        />
      )}
      {archiveNode.error && <EmptyState>Couldn't archive that: {archiveNode.error.message}</EmptyState>}
      {sessionAction.error && <EmptyState>Couldn't do that: {sessionAction.error.message}</EmptyState>}
      {tree.data && rows.length === 0 && !adding && (
        <EmptyState>Nothing here yet. Add a node, or start a chat.</EmptyState>
      )}
    </Panel>
  );
}

function trailing(row: Row): ReactNode {
  if (row.branch === 'temp') return <Tag>aside</Tag>;
  if (row.research) return <Tag>research</Tag>;
  if (row.pr) return <PrBadge number={row.pr.prNumber} url={row.pr.prUrl} state={row.pr.prState} />;
  return row.counts && <StatusCounts counts={row.counts} />;
}

function icon(row: Row): ReactNode {
  switch (row.kind) {
    case 'workItem':
      return <Icons.Branch size={14} />;
    case 'node':
      return row.terminal ? <Icons.Terminal size={14} /> : <Icons.Node size={14} />;
    case 'unsorted':
      return <Icons.Unsorted size={14} />;
    default:
      return row.terminal ? <Icons.Terminal size={14} /> : row.status && <StatusDot status={row.status} />;
  }
}

/** What the row's icon stands for, shown on hover. A session's status dot carries its own hint. */
function iconHint(row: Row): string | undefined {
  switch (row.kind) {
    case 'workItem':
      return 'Branch';
    case 'node':
      return row.terminal ? 'Terminal' : 'Node';
    case 'unsorted':
      return 'Unsorted';
    default:
      return row.terminal ? 'Terminal' : undefined;
  }
}

/**
 * Adding under a row, and the row's own actions. Nodes and terminals show "new node" and "new chat" and keep the rest
 * in a menu; a chat shows only "new node", since its fork buttons already take the room; Unsorted takes chats and
 * terminals only.
 */
function RowActions({
  row,
  busy,
  onNode,
  onChat,
  onAddBranch,
  onRename,
  onArchive,
  onConvert,
  onCollapseOthers,
}: {
  row: Row;
  busy: boolean;
  onNode(): void;
  onChat(kind?: 'terminal'): void;
  onAddBranch(): void;
  onRename(): void;
  onArchive(): void;
  /** Turns a plain node into a terminal, or one turned into a terminal back into a plain node. */
  onConvert(): void;
  onCollapseOthers(): void;
}) {
  const newNode = { label: 'New node', icon: <Icons.NewNode size={14} />, onSelect: onNode, disabled: busy };
  const newChat = { label: 'New chat', icon: <Icons.Plus size={14} />, onSelect: () => onChat(), disabled: busy };
  const newTerminal = {
    label: 'New terminal',
    icon: <Icons.Terminal size={14} />,
    onSelect: () => onChat('terminal'),
    disabled: busy,
  };
  const archive = { label: 'Archive', icon: <Icons.Archive size={14} />, onSelect: onArchive, disabled: busy };
  const button = (item: MenuItem) => (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`${item.label} in ${row.label}`}
      disabled={item.disabled}
      onClick={item.onSelect}
    >
      {item.icon}
    </Button>
  );
  if (row.kind === 'unsorted') {
    return (
      <>
        {button(newChat)}
        {button(newTerminal)}
      </>
    );
  }
  if (row.kind === 'session') {
    return (
      <>
        {button(newNode)}
        {row.terminal && button(newChat)}
        <Menu
          label={`More actions for ${row.label}`}
          items={[...(row.terminal ? [] : [newChat]), newTerminal, archive]}
        />
      </>
    );
  }
  const more: MenuItem[] = [
    newTerminal,
    row.terminal
      ? { label: 'Turn back into a node', icon: <Icons.Node size={14} />, onSelect: onConvert, disabled: busy }
      : { label: 'Turn into terminal', icon: <Icons.Terminal size={14} />, onSelect: onConvert, disabled: busy },
    { label: 'Rename', icon: <Icons.Edit size={14} />, onSelect: onRename },
    { label: 'Add branch', icon: <Icons.Branch size={14} />, onSelect: onAddBranch },
    ...(row.depth === 0
      ? [{ label: 'Collapse others', icon: <Icons.Collapse size={14} />, onSelect: onCollapseOthers }]
      : []),
    archive,
  ];
  return (
    <>
      {button(newNode)}
      {button(newChat)}
      <Menu label={`More actions for ${row.label}`} items={more} />
    </>
  );
}

type SessionAction = 'branch' | 'aside' | 'keep' | 'archive';

function SessionActions({ row, busy, onAction }: { row: Row; busy: boolean; onAction(action: SessionAction): void }) {
  // A branch is forked between turns, so the buttons wait while one runs.
  const midTurn = row.status === 'working' || row.status === 'needs_input';
  const button = (action: SessionAction, label: string, icon: ReactNode) => (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      disabled={busy || (midTurn && (action === 'branch' || action === 'aside'))}
      onClick={() => onAction(action)}
    >
      {icon}
    </Button>
  );
  return (
    <>
      {!row.terminal && button('branch', `Branch ${row.label}`, <Icons.Fork size={14} />)}
      {!row.terminal && button('aside', `Ask aside from ${row.label}`, <Icons.Aside size={14} />)}
      {row.branch === 'temp' && button('keep', `Keep ${row.label}`, <Icons.Keep size={14} />)}
    </>
  );
}

function WorkItemActions({
  row,
  busy,
  onAction,
}: {
  row: Row;
  busy: boolean;
  onAction(action: 'refresh' | 'remove' | 'worktree' | 'close'): void;
}) {
  return (
    <>
      {row.worktreeId ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Close workspace ${row.label}`}
          title="Close workspace: archive its sessions and remove the worktree"
          disabled={busy}
          onClick={() => onAction('close')}
        >
          <Icons.CloseWorkspace size={14} />
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Create worktree for ${row.label}`}
          title="Create a worktree for this branch"
          disabled={busy}
          onClick={() => onAction('worktree')}
        >
          <Icons.AddWorktree size={14} />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Check PR for ${row.label}`}
        disabled={busy}
        onClick={() => onAction('refresh')}
      >
        <Icons.Refresh size={14} />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Remove ${row.label}`}
        disabled={busy}
        onClick={() => onAction('remove')}
      >
        <Icons.Close size={14} />
      </Button>
    </>
  );
}

function NameField({
  depth,
  placeholder,
  repos,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  depth: number;
  placeholder: string;
  /** For a branch: the repos to pick from. */
  repos?: Repo[];
  busy: boolean;
  error: string | undefined;
  onSubmit(name: string, repoId?: string): void;
  onCancel(): void;
}) {
  const [name, setName] = useState('');
  const [repoId, setRepoId] = useState<string>();
  const chosen = repoId ?? repos?.[0]?.id;
  return (
    <TreeField
      depth={depth}
      autoFocus
      aria-label={placeholder}
      placeholder={placeholder}
      maxLength={200}
      readOnly={busy}
      error={error}
      before={
        repos && repos.length > 1 ? (
          <Select
            aria-label="Repo"
            value={chosen}
            onChange={(e) => setRepoId(e.target.value)}
            options={repos.map((r) => ({ value: r.id, label: r.label }))}
          />
        ) : undefined
      }
      value={name}
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && name.trim()) onSubmit(name.trim(), chosen);
        if (e.key === 'Escape') onCancel();
      }}
      onBlur={(e) => {
        // Moving focus to the repo picker isn't leaving the field.
        if (!name.trim() && !e.currentTarget.parentElement?.contains(e.relatedTarget)) onCancel();
      }}
    />
  );
}

/**
 * A node's name as a text field, all selected so typing replaces it. Enter saves; Escape, or leaving the field
 * unchanged, keeps the old name. Leaving it with a new name saves that.
 */
function RenameField({
  depth,
  name,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  depth: number;
  name: string;
  busy: boolean;
  error: string | undefined;
  onSubmit(name: string): void;
  onCancel(): void;
}) {
  const [value, setValue] = useState(name);
  const submit = () => (value.trim() ? onSubmit(value.trim()) : onCancel());
  return (
    <TreeField
      depth={depth}
      autoFocus
      aria-label={`Name for ${name}`}
      maxLength={200}
      readOnly={busy}
      error={error}
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') submit();
        if (e.key === 'Escape') onCancel();
      }}
      onBlur={() => {
        if (!busy && !error) submit();
      }}
    />
  );
}

/** Which nodes are collapsed, remembered per browser. */
function useCollapsed() {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify([...collapsed])), [collapsed]);
  return [collapsed, setCollapsed] as const;
}
