import type { Session, SessionStatus, StatusCounts, Tree, TreeGroup } from '@iw/shared';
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
const session = (id: string, status: SessionStatus = 'idle') => ({ id, title: `t-${id}`, status }) as Session;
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
      groups: [group('g1', [group('g2', [], [session('s-g2')])])],
      features: [
        {
          feature: {
            id: 'f',
            initiativeId: 'i',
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
    expect(drop('feature:f', 'feature:f2', 'after')).toEqual({ kind: 'feature', id: 'f', index: 1 });
    expect(drop('feature:f2', 'feature:f', 'before')).toEqual({ kind: 'feature', id: 'f2', index: 0 });
    expect(drop('feature:f', 'initiative:i', 'inside')).toBeUndefined();
    expect(drop('feature:f', 'group:g1', 'after')).toBeUndefined();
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
