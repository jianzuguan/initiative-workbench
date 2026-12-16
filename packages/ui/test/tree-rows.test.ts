import type { Session, SessionStatus, StatusCounts, Tree, TreeGroup } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import { collapseOthers, toRows, UNSORTED_KEY } from '../src/tree/rows.ts';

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
    });
    expect(rows.find((r) => r.kind === 'unsorted')).toMatchObject({ label: 'Unsorted', initiativeId: null, id: '' });
    expect(rows.find((r) => r.id === 's-u')).toMatchObject({ initiativeId: null, depth: 1 });
  });

  it('shows the sessions of a group nested in a group in that initiative', () => {
    expect(toRows(tree, new Set()).find((r) => r.id === 's-g2')).toMatchObject({ initiativeId: 'i' });
  });

  it('leaves out an empty Unsorted', () => {
    const empty = { ...tree, unsorted: { counts: counts(), sessions: [] } };
    expect(toRows(empty, new Set()).some((r) => r.kind === 'unsorted')).toBe(false);
  });
});

describe('collapseOthers', () => {
  it('collapses every node except the chosen one and the nodes above it', () => {
    expect([...collapseOthers(tree, 'group:g2')].sort()).toEqual(['feature:f', UNSORTED_KEY]);
    expect([...collapseOthers(tree, 'initiative:i')].sort()).toEqual([
      'feature:f',
      'group:g1',
      'group:g2',
      UNSORTED_KEY,
    ]);
  });

  it('collapses earlier siblings and their children, keeping only the path to the chosen node', () => {
    expect([...collapseOthers(tree, 'feature:f')].sort()).toEqual(['group:g1', 'group:g2', UNSORTED_KEY]);
    expect([...collapseOthers(tree, UNSORTED_KEY)].sort()).toEqual([
      'feature:f',
      'group:g1',
      'group:g2',
      'initiative:i',
    ]);
    expect([...collapseOthers(tree, 'session:s-u')].sort()).toEqual([
      'feature:f',
      'group:g1',
      'group:g2',
      'initiative:i',
    ]);
  });

  it('collapses everything for an unknown key', () => {
    expect([...collapseOthers(tree, 'nope')].sort()).toEqual([
      'feature:f',
      'group:g1',
      'group:g2',
      'initiative:i',
      UNSORTED_KEY,
    ]);
  });
});
