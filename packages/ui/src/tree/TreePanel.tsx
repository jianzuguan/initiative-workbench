import type { Repo, SessionView, Tree as TreeData } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';
import {
  Button,
  Dialog,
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
import { type NewSession, useNewSession } from './NodeStart.tsx';
import { placeholderName } from './placeholder.ts';
import { ancestorKeys, collapseOthers, dropMove, type Row, toRows } from './rows.ts';

type Props = {
  /** The picked node. */
  selectedId: string | undefined;
  onSelect(id: string): void;
};

/**
 * A git branch being named under a node. Nodes don't need this: they are created at once with a placeholder name.
 * The app has no way to add a repo for now, so "Add branch" only shows once one is registered (over the API).
 */
type Adding = { kind: 'branch'; under: Row };

const STORAGE_KEY = 'iw-tree-collapsed';

/**
 * The tree panel, the left column's top half: nodes nested in each other, each holding a chat, a terminal or nothing
 * yet. Its title bar starts one of each at the top level.
 */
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
  useReveal(tree.data, selectedId, setCollapsed);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tree'] });
  const newSession = useNewSession(onSelect);
  const create = useMutation({
    mutationFn: async ({ what, name, repoId }: { what: Adding; name: string; repoId?: string }) => {
      if (!repoId) throw new Error('There is no repo to put the branch in.');
      return api.createWorkItem({ nodeId: what.under.id, repoId, branch: name });
    },
    onSuccess: () => {
      setAdding(undefined);
      refresh();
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
  const archiveNode = useMutation({ mutationFn: api.archiveNode, onSettled: refresh });
  // The node with others under it whose archiving waits for a yes.
  const [archiving, setArchiving] = useState<Row>();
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
      action === 'keep' ? api.keepSession(row.id) : api.branchSession(row.id, { temporary: action === 'aside' }),
    onSuccess: (session, { action }) => {
      upsertSession(queryClient, session);
      if (action !== 'keep') onSelect(session.id);
    },
    onSettled: refresh,
  });

  const move = useMutation({
    mutationFn: api.move,
    onSettled: refresh,
  });
  const dragFor = (row: Row): RowDrag => ({
    onStart: () => setDragging(row.key),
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
    expand(what.under.key);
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
      placeholder="Branch name"
      repos={repos.data ?? []}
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
          <Button
            variant="ghost"
            size="icon"
            aria-label="New chat"
            disabled={newSession.isPending}
            onClick={() => addSession({})}
          >
            <Icons.NewChat size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="New terminal"
            disabled={newSession.isPending}
            onClick={() => addSession({ view: 'terminal' })}
          >
            <Icons.Terminal size={14} />
          </Button>
        </span>
      }
    >
      <Tree label="Tree">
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
              selected={row.kind === 'node' && row.id === selectedId}
              onSelect={row.kind === 'node' ? () => onSelect(row.id) : undefined}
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
                    {row.holds === 'chat' && (
                      <ChatActions
                        row={row}
                        busy={sessionAction.isPending}
                        onAction={(action) => sessionAction.mutate({ row, action })}
                      />
                    )}
                    <RowActions
                      row={row}
                      busy={newSession.isPending || createNode.isPending || archiveNode.isPending}
                      onNode={() => addNode(row)}
                      onStart={(view) => addSession({ parentId: row.id, view }, row)}
                      onAddBranch={repos.data?.length ? () => startAdding({ kind: 'branch', under: row }) : undefined}
                      onRename={() => startRenaming(row)}
                      onArchive={() => (row.expanded === undefined ? archiveNode.mutate(row.id) : setArchiving(row))}
                      onCollapseOthers={() => tree.data && setCollapsed(collapseOthers(tree.data, row.key, collapsed))}
                    />
                  </>
                )
              }
            />,
          ];
          if (adding?.under.key === row.key) {
            out.push(nameField(adding, row.depth + 1));
          }
          return out;
        })}
      </Tree>
      {createNode.error && <EmptyState>Couldn't add that: {createNode.error.message}</EmptyState>}
      {newSession.error && <EmptyState>Couldn't start a session: {newSession.error.message}</EmptyState>}
      {move.error && <EmptyState>Couldn't move that: {move.error.message}</EmptyState>}
      {workItem.error && <EmptyState>Couldn't update that branch: {workItem.error.message}</EmptyState>}
      {closing && (
        <CloseWorkspaceDialog
          worktreeId={closing.worktreeId}
          label={closing.label}
          onClose={() => setClosing(undefined)}
        />
      )}
      {archiving && (
        <Dialog
          open
          onOpenChange={() => setArchiving(undefined)}
          title={`Archive ${archiving.label}?`}
          description="Everything under it is archived too, and its chats and terminals stop. Nothing is deleted."
        >
          <span>
            <Button
              size="xs"
              variant="primary"
              onClick={() => {
                archiveNode.mutate(archiving.id);
                setArchiving(undefined);
              }}
            >
              <Icons.Archive size={12} />
              Archive all
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setArchiving(undefined)}>
              Cancel
            </Button>
          </span>
        </Dialog>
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
  if (row.kind === 'workItem') return <Icons.Branch size={14} />;
  if (row.holds === 'terminal') return <Icons.Terminal size={14} />;
  return row.status ? <StatusDot status={row.status} /> : <Icons.Node size={14} />;
}

/** What the row's icon stands for, shown on hover. A chat's status dot carries its own hint. */
function iconHint(row: Row): string | undefined {
  if (row.kind === 'workItem') return 'Branch';
  if (row.holds === 'terminal') return 'Terminal';
  return row.holds ? undefined : 'Node';
}

/**
 * What every node can do, whatever it holds: get nodes, chats and terminals under it, be renamed and archived. "New
 * node" is a button and so is "New chat", except on a chat, whose fork buttons already take the room; the rest is in
 * a menu.
 */
function RowActions({
  row,
  busy,
  onNode,
  onStart,
  onAddBranch,
  onRename,
  onArchive,
  onCollapseOthers,
}: {
  row: Row;
  busy: boolean;
  onNode(): void;
  onStart(view: SessionView): void;
  /** Absent while no repo is registered, so there is nowhere to put a branch. */
  onAddBranch?: () => void;
  onRename(): void;
  onArchive(): void;
  onCollapseOthers(): void;
}) {
  const newNode = { label: 'New node', icon: <Icons.NewNode size={14} />, onSelect: onNode, disabled: busy };
  const newChat = {
    label: 'New chat',
    icon: <Icons.NewChat size={14} />,
    onSelect: () => onStart('chat'),
    disabled: busy,
  };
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
  const isChat = row.holds === 'chat';
  const more: MenuItem[] = [
    ...(isChat ? [newChat] : []),
    {
      label: 'New terminal',
      icon: <Icons.Terminal size={14} />,
      onSelect: () => onStart('terminal'),
      disabled: busy,
    },
    { label: 'Rename', icon: <Icons.Edit size={14} />, onSelect: onRename },
    ...(onAddBranch ? [{ label: 'Add branch', icon: <Icons.Branch size={14} />, onSelect: onAddBranch }] : []),
    ...(row.depth === 0
      ? [{ label: 'Collapse others', icon: <Icons.Collapse size={14} />, onSelect: onCollapseOthers }]
      : []),
    { label: 'Archive', icon: <Icons.Archive size={14} />, onSelect: onArchive, disabled: busy },
  ];
  return (
    <>
      {button(newNode)}
      {!isChat && button(newChat)}
      <Menu label={`More actions for ${row.label}`} items={more} />
    </>
  );
}

type SessionAction = 'branch' | 'aside' | 'keep';

function ChatActions({ row, busy, onAction }: { row: Row; busy: boolean; onAction(action: SessionAction): void }) {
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
      {button('branch', `Branch ${row.label}`, <Icons.Fork size={14} />)}
      {button('aside', `Ask aside from ${row.label}`, <Icons.Aside size={14} />)}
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

/**
 * Opens the rows above a newly picked node once it is in the tree, so its row shows (one started from a
 * collapsed node, or opened from the inbox). Once per pick: collapsing its parent afterwards sticks, until something else is picked.
 */
function useReveal(
  tree: TreeData | undefined,
  selectedId: string | undefined,
  setCollapsed: (update: (all: Set<string>) => Set<string>) => void,
) {
  const revealed = useRef<string>(undefined);
  useEffect(() => {
    if (!tree || !selectedId || revealed.current === selectedId) return;
    const key = `node:${selectedId}`;
    if (!toRows(tree, new Set()).some((r) => r.key === key)) return;
    revealed.current = selectedId;
    const above = ancestorKeys(tree, key);
    if (above.length) setCollapsed((all) => new Set([...all].filter((k) => !above.includes(k))));
  }, [tree, selectedId, setCollapsed]);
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
