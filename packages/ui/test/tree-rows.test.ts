import type { Session, SessionStatus, StatusCounts, Tree, TreeGroup, WorkItem } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { collapseOthers, dropMove, toRows, UNSORTED_KEY } from '../src/tree/rows.ts';

const counts = (over: Partial<Record<SessionStatus, number>> = {}): StatusCounts => ({
  idle: 0,
  working: 0,
  needs_input: 0,
  ready_for_review: 0,
  done: 0,
  failed: 0,
  stopped: 0,
  ...over,
});
const session = (id: string, status: SessionStatus = 'idle', more: Partial<Session> = {}) =>
  ({ id, title: `t-${id}`, status, kind: 'main', parentSessionId: null, ...more }) as Session;
const group = (id: string, groups: TreeGroup[] = [], sessions: Session[] = []): TreeGroup => ({
  group: { id, initiativeId: 'i', parentGroupId: null, name: `g-${id}`, order: 0, archivedAt: null },
  counts: counts({ working: 1 }),
  groups,
  sessions,
});

const tree: Tree = {
  initiatives: [
    {
      initiative: {
        id: 'i',
        slug: 'i',
        name: 'Init',
        description: '',
        order: 0,
        cwd: '/',
        createdAt: 't',
        archivedAt: null,
      },
      counts: counts({ needs_input: 1 }),
      directions: [],
      groups: [group('g1', [group('g2', [], [session('s-g2')])])],
      features: [
        {
          feature: {
            id: 'f',
            initiativeId: 'i',
            directionId: null,
            name: 'Feat',
            description: '',
            order: 0,
            statusOverride: null,
            createdAt: 't',
            closedAt: null,
          },
          status: 'working',
          counts: counts(),
          workItems: [],
          sessions: [session('s-f', 'working')],
        },
      ],
      sessions: [session('s-i', 'needs_input')],
    },
  ],
  unsorted: { counts: counts(), sessions: [session('s-u')] },
};

const keys = (collapsed: string[] = []) => toRows(tree, new Set(collapsed)).map((r) => `${r.depth}:${r.key}`);

describe('toRows', () => {
  it('lists groups, then features, then sessions under each initiative, then Unsorted', () => {
    expect(keys()).toEqual([
      '0:initiative:i',
      '1:group:g1',
      '2:group:g2',
      '3:session:s-g2',
      '1:feature:f',
      '2:session:s-f',
      '1:session:s-i',
      '0:unsorted:',
      '1:session:s-u',
    ]);
  });

  it('hides the children of collapsed nodes', () => {
    expect(keys(['group:g1', 'feature:f', UNSORTED_KEY])).toEqual([
      '0:initiative:i',
      '1:group:g1',
      '1:feature:f',
      '1:session:s-i',
      '0:unsorted:',
    ]);
    expect(keys(['initiative:i'])).toEqual(['0:initiative:i', '0:unsorted:', '1:session:s-u']);
    expect(keys(['group:g2'])).toContain('2:group:g2');
    expect(keys(['group:g2'])).not.toContain('3:session:s-g2');
  });

  it('carries what each row needs to draw and act on', () => {
    const rows = toRows(tree, new Set(['group:g1']));
    expect(rows[0]).toEqual({
      key: 'initiative:i',
      kind: 'initiative',
      id: 'i',
      depth: 0,
      label: 'Init',
      expanded: true,
      counts: counts({ needs_input: 1 }),
      initiativeId: 'i',
      parentKey: null,
    });
    expect(rows.find((r) => r.kind === 'group')).toMatchObject({
      label: 'g-g1',
      expanded: false,
      counts: counts({ working: 1 }),
      initiativeId: 'i',
    });
    expect(rows.find((r) => r.kind === 'feature')).toMatchObject({
      label: 'Feat',
      expanded: true,
      featureStatus: 'working',
      counts: counts(),
      initiativeId: 'i',
    });
    expect(rows.find((r) => r.id === 's-i')).toEqual({
      key: 'session:s-i',
      kind: 'session',
      id: 's-i',
      depth: 1,
      label: 't-s-i',
      status: 'needs_input',
      initiativeId: 'i',
      parentKey: 'initiative:i',
    });
    expect(rows.find((r) => r.kind === 'unsorted')).toMatchObject({ label: 'Unsorted', initiativeId: null, id: '' });
    expect(rows.find((r) => r.id === 's-u')).toMatchObject({ initiativeId: null, depth: 1 });
  });

  it('shows the sessions of a group nested in a group in that initiative', () => {
    expect(toRows(tree, new Set()).find((r) => r.id === 's-g2')).toMatchObject({ initiativeId: 'i' });
  });

  it('links every row to the row it sits under', () => {
    const parents = Object.fromEntries(toRows(tree, new Set()).map((r) => [r.key, r.parentKey]));
    expect(parents).toEqual({
      'initiative:i': null,
      'group:g1': 'initiative:i',
      'group:g2': 'group:g1',
      'session:s-g2': 'group:g2',
      'feature:f': 'initiative:i',
      'session:s-f': 'feature:f',
      'session:s-i': 'initiative:i',
      [UNSORTED_KEY]: null,
      'session:s-u': UNSORTED_KEY,
    });
  });

  it('leaves out an empty Unsorted', () => {
    const empty = { ...tree, unsorted: { counts: counts(), sessions: [] } };
    expect(toRows(empty, new Set()).some((r) => r.kind === 'unsorted')).toBe(false);
  });
});

describe('collapseOthers', () => {
  const others = (key: string, collapsed: string[] = []) => [...collapseOthers(tree, key, new Set(collapsed))].sort();

  it('collapses every other node, keeping the chosen one and the nodes above it open', () => {
    expect(others('group:g2')).toEqual(['feature:f', UNSORTED_KEY]);
    expect(others('feature:f')).toEqual(['group:g1', 'group:g2', UNSORTED_KEY]);
    expect(others(UNSORTED_KEY)).toEqual(['feature:f', 'group:g1', 'group:g2', 'initiative:i']);
    expect(others('session:s-u')).toEqual(['feature:f', 'group:g1', 'group:g2', 'initiative:i']);
  });

  it('leaves the nodes below the chosen one as they were', () => {
    expect(others('initiative:i')).toEqual([UNSORTED_KEY]);
    expect(others('initiative:i', ['group:g2', UNSORTED_KEY])).toEqual(['group:g2', UNSORTED_KEY]);
    expect(others('group:g1', ['group:g2', 'initiative:i'])).toEqual(['feature:f', 'group:g2', UNSORTED_KEY]);
  });

  it('collapses everything for an unknown key', () => {
    expect(others('nope')).toEqual(['feature:f', 'group:g1', 'group:g2', 'initiative:i', UNSORTED_KEY]);
  });
});

describe('dropMove', () => {
  const initiativeNode = tree.initiatives[0] as Tree['initiatives'][number];
  const firstFeature = initiativeNode.features[0] as (typeof initiativeNode.features)[number];
  const big: Tree = {
    ...tree,
    initiatives: [
      {
        ...initiativeNode,
        groups: [...initiativeNode.groups, group('g3')],
        features: [...initiativeNode.features, { ...firstFeature, feature: { ...firstFeature.feature, id: 'f2' } }],
        sessions: [...initiativeNode.sessions, session('s-i2')],
      },
      {
        ...initiativeNode,
        initiative: { ...initiativeNode.initiative, id: 'j', name: 'Other' },
        groups: [{ ...group('gj'), group: { ...group('gj').group, initiativeId: 'j' } }],
        features: [],
        sessions: [],
      },
    ],
  };
  const drop = (dragged: string, target: string, position: 'before' | 'after' | 'inside') =>
    dropMove(big, dragged, target, position);

  it('reorders initiatives among themselves only', () => {
    expect(drop('initiative:i', 'initiative:j', 'after')).toEqual({ kind: 'initiative', id: 'i', index: 1 });
    expect(drop('initiative:j', 'initiative:i', 'before')).toEqual({ kind: 'initiative', id: 'j', index: 0 });
    expect(drop('initiative:i', 'initiative:j', 'inside')).toBeUndefined();
    expect(drop('initiative:i', 'group:gj', 'before')).toBeUndefined();
  });

  it('reorders features within their initiative', () => {
    expect(drop('feature:f', 'feature:f2', 'after')).toEqual({ kind: 'feature', id: 'f', parentId: 'i', index: 1 });
    expect(drop('feature:f2', 'feature:f', 'before')).toEqual({ kind: 'feature', id: 'f2', parentId: 'i', index: 0 });
    expect(drop('feature:f', 'initiative:i', 'inside')).toEqual({ kind: 'feature', id: 'f', parentId: 'i', index: 1 });
    expect(drop('feature:f', 'initiative:j', 'inside')).toBeUndefined();
    expect(drop('feature:f', 'group:g1', 'after')).toBeUndefined();
    expect(drop('feature:f', 'group:g1', 'inside')).toBeUndefined();
  });

  it('moves a group next to another group, or inside a group or its initiative', () => {
    expect(drop('group:g3', 'group:g1', 'before')).toEqual({ kind: 'group', id: 'g3', parentId: 'i', index: 0 });
    expect(drop('group:g3', 'group:g2', 'after')).toEqual({ kind: 'group', id: 'g3', parentId: 'g1', index: 1 });
    expect(drop('group:g3', 'group:g1', 'inside')).toEqual({ kind: 'group', id: 'g3', parentId: 'g1', index: 1 });
    expect(drop('group:g2', 'initiative:i', 'inside')).toEqual({ kind: 'group', id: 'g2', parentId: 'i', index: 2 });
  });

  it('never moves a group into itself, below itself, or into another initiative', () => {
    expect(drop('group:g1', 'group:g2', 'inside')).toBeUndefined();
    expect(drop('group:g1', 'group:g2', 'before')).toBeUndefined();
    expect(drop('group:g1', 'group:gj', 'after')).toBeUndefined();
    expect(drop('group:g1', 'initiative:j', 'inside')).toBeUndefined();
    expect(drop('group:g1', 'feature:f', 'inside')).toBeUndefined();
    expect(drop('group:g1', 'session:s-i', 'inside')).toBeUndefined();
  });

  it('moves a session next to another session or last inside any container', () => {
    expect(drop('session:s-u', 'session:s-i', 'before')).toEqual({
      kind: 'session',
      id: 's-u',
      parentId: 'i',
      index: 0,
    });
    expect(drop('session:s-i', 'session:s-i2', 'after')).toEqual({
      kind: 'session',
      id: 's-i',
      parentId: 'i',
      index: 1,
    });
    expect(drop('session:s-i', 'session:s-u', 'after')).toEqual({
      kind: 'session',
      id: 's-i',
      parentId: null,
      index: 1,
    });
    expect(drop('session:s-u', 'feature:f', 'inside')).toEqual({ kind: 'session', id: 's-u', parentId: 'f', index: 1 });
    expect(drop('session:s-u', 'group:g2', 'inside')).toEqual({ kind: 'session', id: 's-u', parentId: 'g2', index: 1 });
    expect(drop('session:s-u', 'initiative:j', 'inside')).toEqual({
      kind: 'session',
      id: 's-u',
      parentId: 'j',
      index: 0,
    });
    expect(drop('session:s-i', UNSORTED_KEY, 'inside')).toEqual({
      kind: 'session',
      id: 's-i',
      parentId: null,
      index: 1,
    });
    expect(drop('session:s-i', 'session:s-u', 'inside')).toBeUndefined();
    expect(drop('session:s-i', 'group:g1', 'before')).toBeUndefined();
  });

  it('ignores drops on itself, unknown rows and dragging Unsorted', () => {
    expect(drop('session:s-i', 'session:s-i', 'after')).toBeUndefined();
    expect(drop('session:nope', 'session:s-i', 'after')).toBeUndefined();
    expect(drop('session:s-i', 'session:nope', 'after')).toBeUndefined();
    expect(drop(UNSORTED_KEY, 'initiative:i', 'before')).toBeUndefined();
  });

  it('counts only sessions really in Unsorted, not ones left there by an archived place', () => {
    const orphan = { ...session('s-o'), initiativeId: 'gone' } as Session;
    const withOrphan: Tree = {
      ...big,
      unsorted: { counts: counts(), sessions: [orphan, session('s-u'), session('s-v')] },
    };
    expect(toRows(withOrphan, new Set()).find((r) => r.id === 's-o')).toMatchObject({ orphaned: true });
    expect(toRows(withOrphan, new Set()).find((r) => r.id === 's-u')?.orphaned).toBeUndefined();
    expect(dropMove(withOrphan, 'session:s-i', 'session:s-u', 'after')).toEqual({
      kind: 'session',
      id: 's-i',
      parentId: null,
      index: 1,
    });
    expect(dropMove(withOrphan, 'session:s-i', UNSORTED_KEY, 'inside')).toMatchObject({ index: 2 });
    expect(dropMove(withOrphan, 'session:s-i', 'session:s-o', 'before')).toBeUndefined();
    expect(dropMove(withOrphan, 'session:s-o', 'feature:f', 'inside')).toMatchObject({ id: 's-o', parentId: 'f' });
  });
});

describe('work items', () => {
  const item = (id: string, branch: string, pr: Partial<WorkItem> = {}): WorkItem => ({
    id,
    featureId: 'f',
    repoId: 'r',
    worktreeId: null,
    branch,
    stackedOnWorkItemId: null,
    prNumber: null,
    prUrl: null,
    prState: null,
    prCheckedAt: null,
    order: 0,
    ...pr,
  });
  const withItems: Tree = structuredClone(tree);
  const feature = withItems.initiatives[0]?.features[0];
  if (feature) {
    feature.workItems = [
      item('w1', 'feat/a', { prNumber: 7, prUrl: 'https://x/pull/7', prState: 'approved' }),
      item('w2', 'feat/b', { worktreeId: 'wt-2' }),
    ];
  }
  const rows = toRows(withItems, new Set());

  it('lists a feature’s branches before its sessions, labelled by branch with their PR', () => {
    const under = rows.filter((r) => r.parentKey === 'feature:f').map((r) => `${r.depth}:${r.key}:${r.label}`);
    expect(under).toEqual(['2:workItem:w1:feat/a', '2:workItem:w2:feat/b', '2:session:s-f:t-s-f']);
    expect(rows.find((r) => r.key === 'workItem:w1')).toMatchObject({
      kind: 'workItem',
      id: 'w1',
      initiativeId: 'i',
      pr: { prNumber: 7, prUrl: 'https://x/pull/7', prState: 'approved' },
      worktreeId: null,
    });
    expect(rows.find((r) => r.key === 'workItem:w2')?.worktreeId).toBe('wt-2');
    expect(rows.find((r) => r.key === 'workItem:w2')?.pr).toEqual({ prNumber: null, prUrl: null, prState: null });
  });

  it('hides branches with their collapsed feature', () => {
    expect(toRows(withItems, new Set(['feature:f'])).some((r) => r.kind === 'workItem')).toBe(false);
  });

  it('never drags a branch, nor drops anything inside one', () => {
    expect(dropMove(withItems, 'workItem:w1', 'workItem:w2', 'after')).toBeUndefined();
    expect(dropMove(withItems, 'workItem:w1', 'feature:f', 'inside')).toBeUndefined();
    expect(dropMove(withItems, 'session:s-i', 'workItem:w1', 'inside')).toBeUndefined();
    expect(dropMove(withItems, 'session:s-i', 'workItem:w1', 'before')).toBeUndefined();
    expect(dropMove(withItems, 'session:s-i', 'session:s-f', 'before')).toMatchObject({ parentId: 'f', index: 0 });
  });
});

describe('branch sessions', () => {
  const withBranches: Tree = structuredClone(tree);
  const node = withBranches.initiatives[0];
  if (node) {
    node.sessions = [
      session('b2', 'idle', { parentSessionId: 's-i', kind: 'temp' }),
      session('s-i', 'needs_input'),
      session('b1', 'working', { parentSessionId: 's-i', kind: 'branch' }),
      session('b1a', 'idle', { parentSessionId: 'b1', kind: 'branch' }),
      session('lost', 'idle', { parentSessionId: 'elsewhere', kind: 'branch' }),
    ];
  }
  const shown = (collapsed: string[] = []) =>
    toRows(withBranches, new Set(collapsed))
      .filter((r) => r.kind === 'session' && r.initiativeId === 'i' && r.depth >= 1 && r.parentKey !== 'feature:f')
      .filter((r) => !r.key.includes('s-g2'))
      .map((r) => `${r.depth}:${r.id}:${r.branch ?? 'main'}:${r.expanded ?? '-'}`);

  it('draws branches under the session they came from, in order, nested as deep as they go', () => {
    expect(shown()).toEqual([
      '1:s-i:main:true',
      '2:b2:temp:-',
      '2:b1:branch:true',
      '3:b1a:branch:-',
      '1:lost:branch:-',
    ]);
    const rows = toRows(withBranches, new Set());
    expect(rows.find((r) => r.id === 'b1a')?.parentKey).toBe('session:b1');
    expect(rows.find((r) => r.id === 'b2')?.parentKey).toBe('session:s-i');
  });

  it('folds a session’s branches away', () => {
    expect(shown(['session:b1'])).toEqual(['1:s-i:main:true', '2:b2:temp:-', '2:b1:branch:false', '1:lost:branch:-']);
    expect(shown(['session:s-i'])).toEqual(['1:s-i:main:false', '1:lost:branch:-']);
  });

  it('never drags a branch, and never drops beside one', () => {
    expect(dropMove(withBranches, 'session:b1', 'session:s-u', 'after')).toBeUndefined();
    expect(dropMove(withBranches, 'session:b1', 'feature:f', 'inside')).toBeUndefined();
    expect(dropMove(withBranches, 'session:s-u', 'session:b1', 'before')).toBeUndefined();
    expect(dropMove(withBranches, 'session:s-u', 'session:b1', 'inside')).toBeUndefined();
    expect(dropMove(withBranches, 'session:s-u', 'session:s-i', 'before')).toMatchObject({ parentId: 'i', index: 0 });
  });
});

describe('terminal rows', () => {
  it('marks terminal sessions, and only those', () => {
    const withTerminal: Tree = structuredClone(tree);
    const node = withTerminal.initiatives[0];
    if (node) node.sessions = [session('sh', 'idle', { kind: 'terminal' }), session('s-i')];
    const rows = toRows(withTerminal, new Set());
    expect(rows.find((r) => r.id === 'sh')).toMatchObject({ terminal: true, kind: 'session' });
    expect(rows.find((r) => r.id === 'sh')?.branch).toBeUndefined();
    expect(rows.find((r) => r.id === 's-i')?.terminal).toBeUndefined();
  });

  it('marks research sessions, and only those', () => {
    const withResearch: Tree = structuredClone(tree);
    const node = withResearch.initiatives[0];
    if (node) node.sessions = [session('r', 'idle', { kind: 'research' }), session('s-i')];
    const rows = toRows(withResearch, new Set());
    expect(rows.find((r) => r.id === 'r')).toMatchObject({ research: true, kind: 'session' });
    expect(rows.find((r) => r.id === 's-i')?.research).toBeUndefined();
  });
});

describe('directions', () => {
  const base = tree.initiatives[0] as Tree['initiatives'][number];
  const baseFeature = base.features[0] as (typeof base.features)[number];
  const direction = (id: string, state: 'exploring' | 'chosen' | 'dropped', more: object = {}) => ({
    direction: {
      id,
      initiativeId: 'i',
      name: `d-${id}`,
      description: '',
      state,
      order: 0,
      createdAt: 't',
      archivedAt: null,
    },
    counts: counts({ working: 2 }),
    features: [],
    sessions: [],
    ...more,
  });
  const withDirections: Tree = {
    ...tree,
    initiatives: [
      {
        ...base,
        directions: [
          direction('d1', 'chosen', {
            features: [
              {
                ...baseFeature,
                feature: { ...baseFeature.feature, id: 'fd', directionId: 'd1' },
                workItems: [],
                sessions: [session('s-fd')],
              },
            ],
            sessions: [session('s-d1', 'idle', { directionId: 'd1' }), session('s-d1b', 'idle', { directionId: 'd1' })],
          }),
          direction('d2', 'dropped'),
        ],
      },
      {
        ...base,
        initiative: { ...base.initiative, id: 'j', name: 'Other' },
        directions: [
          {
            ...direction('dj', 'exploring'),
            direction: { ...direction('dj', 'exploring').direction, initiativeId: 'j' },
          },
        ],
        groups: [],
        features: [],
        sessions: [],
      },
    ],
  };
  const rows = toRows(withDirections, new Set());
  const drop = (dragged: string, target: string, position: 'before' | 'after' | 'inside') =>
    dropMove(withDirections, dragged, target, position);

  it('lists directions first under their initiative, each with its features and then its sessions', () => {
    const under = (key: string) => rows.filter((r) => r.parentKey === key).map((r) => `${r.depth}:${r.key}`);
    expect(under('initiative:i')).toEqual([
      '1:direction:d1',
      '1:direction:d2',
      '1:group:g1',
      '1:feature:f',
      '1:session:s-i',
    ]);
    expect(under('direction:d1')).toEqual(['2:feature:fd', '2:session:s-d1', '2:session:s-d1b']);
    expect(under('feature:fd')).toEqual(['3:session:s-fd']);
  });

  it('carries a direction’s state and counts, and folds it away', () => {
    expect(rows.find((r) => r.key === 'direction:d1')).toEqual({
      key: 'direction:d1',
      kind: 'direction',
      id: 'd1',
      depth: 1,
      label: 'd-d1',
      expanded: true,
      counts: counts({ working: 2 }),
      directionState: 'chosen',
      initiativeId: 'i',
      parentKey: 'initiative:i',
    });
    const folded = toRows(withDirections, new Set(['direction:d1'])).map((r) => r.key);
    expect(folded).toContain('direction:d1');
    expect(folded).not.toContain('feature:fd');
    expect(folded).not.toContain('session:s-d1');
    expect(folded).toContain('direction:d2');
  });

  it('marks a session left in Unsorted by an archived direction as orphaned', () => {
    const orphan: Tree = {
      ...tree,
      unsorted: { counts: counts(), sessions: [session('o', 'idle', { directionId: 'gone' })] },
    };
    expect(toRows(orphan, new Set()).find((r) => r.key === 'session:o')?.orphaned).toBe(true);
  });

  it('reorders directions within their initiative, and nothing goes inside a direction but features and sessions', () => {
    expect(drop('direction:d1', 'direction:d2', 'after')).toEqual({ kind: 'direction', id: 'd1', index: 1 });
    expect(drop('direction:d2', 'direction:d1', 'before')).toEqual({ kind: 'direction', id: 'd2', index: 0 });
    expect(drop('direction:d1', 'direction:dj', 'before')).toBeUndefined();
    expect(drop('direction:d1', 'initiative:i', 'inside')).toBeUndefined();
    expect(drop('group:g1', 'direction:d1', 'inside')).toBeUndefined();
    expect(drop('direction:d1', 'group:g1', 'before')).toBeUndefined();
  });

  it('moves a feature into a direction of its initiative, beside its features, or back out', () => {
    expect(drop('feature:f', 'direction:d1', 'inside')).toEqual({ kind: 'feature', id: 'f', parentId: 'd1', index: 1 });
    expect(drop('feature:f', 'feature:fd', 'before')).toEqual({ kind: 'feature', id: 'f', parentId: 'd1', index: 0 });
    expect(drop('feature:fd', 'feature:f', 'after')).toEqual({ kind: 'feature', id: 'fd', parentId: 'i', index: 1 });
    expect(drop('feature:f', 'direction:dj', 'inside')).toBeUndefined();
  });

  it('moves a session into a direction or beside its sessions', () => {
    expect(drop('session:s-i', 'direction:d1', 'inside')).toEqual({
      kind: 'session',
      id: 's-i',
      parentId: 'd1',
      index: 2,
    });
    expect(drop('session:s-i', 'session:s-d1', 'after')).toEqual({
      kind: 'session',
      id: 's-i',
      parentId: 'd1',
      index: 1,
    });
  });
});
