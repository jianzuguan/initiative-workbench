import type { CreateSessionRequest } from '@iw/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { api } from '../api/http.ts';
import { upsertSession } from '../api/live.tsx';
import {
  Button,
  type DropPosition,
  EmptyState,
  FeatureStatusBadge,
  Icons,
  Panel,
  type RowDrag,
  StatusCounts,
  StatusDot,
  Tree,
  TreeField,
  TreeRow,
} from '../design-system/index.ts';
import { collapseOthers, dropMove, type Row, toRows } from './rows.ts';

type Props = { selectedId: string | undefined; onSelect(id: string): void };

/** What is being named in place: a new initiative (at the top) or a group or feature under a row. */
type Adding = { kind: 'initiative' } | { kind: 'group' | 'feature'; under: Row };

const STORAGE_KEY = 'iw-tree-collapsed';

/** The left column's top half: initiatives, their groups, features and sessions, plus Unsorted. */
export function InitiativeTree({ selectedId, onSelect }: Props) {
  const queryClient = useQueryClient();
  const tree = useQuery({ queryKey: ['tree'], queryFn: api.tree });
  const [collapsed, setCollapsed] = useCollapsed();
  const [adding, setAdding] = useState<Adding>();
  const [dragging, setDragging] = useState<string>();
  const rows = useMemo(() => (tree.data ? toRows(tree.data, collapsed) : []), [tree.data, collapsed]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['tree'] });
  const newSession = useMutation({
    mutationFn: (placement: Omit<CreateSessionRequest, 'title'>) =>
      api.createSession({ title: `Session ${new Date().toLocaleTimeString()}`, ...placement }),
    onSuccess: (session) => {
      upsertSession(queryClient, session);
      refresh();
      onSelect(session.id);
    },
  });
  const create = useMutation({
    mutationFn: async ({ what, name }: { what: Adding; name: string }) => {
      if (what.kind === 'initiative') return api.createInitiative({ name });
      const initiativeId = what.under.initiativeId ?? '';
      if (what.kind === 'feature') return api.createFeature({ initiativeId, name });
      const parentGroupId = what.under.kind === 'group' ? what.under.id : undefined;
      return api.createGroup({ initiativeId, name, ...(parentGroupId ? { parentGroupId } : {}) });
    },
    onSuccess: () => {
      setAdding(undefined);
      refresh();
    },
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
    if (what.kind !== 'initiative') expand(what.under.key);
    setAdding(what);
  };
  const sessionIn = (row: Row): Omit<CreateSessionRequest, 'title'> => {
    if (row.kind === 'feature') return { featureId: row.id };
    if (row.kind === 'group') return { groupId: row.id };
    if (row.kind === 'initiative') return { initiativeId: row.id };
    return {};
  };

  const nameField = (what: Adding, depth: number) => (
    <NameField
      key="adding"
      depth={depth}
      placeholder={`New ${what.kind} name`}
      busy={create.isPending}
      error={create.error?.message}
      onCancel={() => {
        create.reset();
        setAdding(undefined);
      }}
      onSubmit={(name) => {
        if (!create.isPending) create.mutate({ what, name });
      }}
    />
  );
  const addSession = (placement: Omit<CreateSessionRequest, 'title'>) => {
    if (!newSession.isPending) newSession.mutate(placement);
  };

  return (
    <Panel
      title="Initiatives"
      testId="panel-tree"
      actions={
        <span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="New initiative"
            onClick={() => setAdding({ kind: 'initiative' })}
          >
            <Icons.Initiative size={14} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="New session"
            disabled={newSession.isPending}
            onClick={() => addSession({})}
          >
            <Icons.Plus size={14} />
          </Button>
        </span>
      }
    >
      <Tree label="Initiatives">
        {adding?.kind === 'initiative' && nameField(adding, 0)}
        {rows.flatMap((row) => {
          const out: ReactNode[] = [
            <TreeRow
              key={row.key}
              depth={row.depth}
              label={row.label}
              icon={icon(row)}
              expanded={row.expanded}
              onToggle={() => toggle(row.key)}
              selected={row.kind === 'session' && row.id === selectedId}
              onSelect={row.kind === 'session' ? () => onSelect(row.id) : undefined}
              muted={row.kind === 'unsorted'}
              drag={dragFor(row)}
              trailing={
                row.featureStatus ? (
                  <FeatureStatusBadge status={row.featureStatus} />
                ) : (
                  row.counts && <StatusCounts counts={row.counts} />
                )
              }
              actions={
                row.kind === 'session' ? undefined : (
                  <RowActions
                    row={row}
                    onNewSession={() => addSession(sessionIn(row))}
                    onAdd={(kind) => startAdding({ kind, under: row })}
                    onCollapseOthers={() => tree.data && setCollapsed(collapseOthers(tree.data, row.key, collapsed))}
                  />
                )
              }
            />,
          ];
          if (adding && adding.kind !== 'initiative' && adding.under.key === row.key) {
            out.push(nameField(adding, row.depth + 1));
          }
          return out;
        })}
      </Tree>
      {newSession.error && <EmptyState>Couldn't start a session: {newSession.error.message}</EmptyState>}
      {move.error && <EmptyState>Couldn't move that: {move.error.message}</EmptyState>}
      {tree.data && rows.length === 0 && !adding && (
        <EmptyState>No initiatives yet. Add one, or start a session.</EmptyState>
      )}
    </Panel>
  );
}

function icon(row: Row): ReactNode {
  switch (row.kind) {
    case 'initiative':
      return <Icons.Initiative size={14} />;
    case 'group':
      return <Icons.Group size={14} />;
    case 'feature':
      return <Icons.Feature size={14} />;
    case 'unsorted':
      return <Icons.Unsorted size={14} />;
    default:
      return row.status && <StatusDot status={row.status} />;
  }
}

function RowActions({
  row,
  onNewSession,
  onAdd,
  onCollapseOthers,
}: {
  row: Row;
  onNewSession(): void;
  onAdd(kind: 'group' | 'feature'): void;
  onCollapseOthers(): void;
}) {
  return (
    <>
      <Button variant="ghost" size="icon" aria-label={`New session in ${row.label}`} onClick={onNewSession}>
        <Icons.Plus size={14} />
      </Button>
      {(row.kind === 'initiative' || row.kind === 'group') && (
        <Button variant="ghost" size="icon" aria-label={`New group in ${row.label}`} onClick={() => onAdd('group')}>
          <Icons.Group size={14} />
        </Button>
      )}
      {row.kind === 'initiative' && (
        <Button variant="ghost" size="icon" aria-label={`New feature in ${row.label}`} onClick={() => onAdd('feature')}>
          <Icons.Feature size={14} />
        </Button>
      )}
      {row.kind === 'initiative' && (
        <Button variant="ghost" size="icon" aria-label={`Collapse others`} onClick={onCollapseOthers}>
          <Icons.Collapse size={14} />
        </Button>
      )}
    </>
  );
}

function NameField({
  depth,
  placeholder,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  depth: number;
  placeholder: string;
  busy: boolean;
  error: string | undefined;
  onSubmit(name: string): void;
  onCancel(): void;
}) {
  const [name, setName] = useState('');
  return (
    <TreeField
      depth={depth}
      autoFocus
      aria-label={placeholder}
      placeholder={placeholder}
      maxLength={200}
      readOnly={busy}
      error={error}
      value={name}
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && name.trim()) onSubmit(name.trim());
        if (e.key === 'Escape') onCancel();
      }}
      onBlur={() => {
        if (!name.trim()) onCancel();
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
