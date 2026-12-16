import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { type GhRunner, PrPoller } from '../src/github/pr-poller.ts';
import type { GhPr } from '../src/github/pr-state.ts';
import { createFeature } from '../src/store/features.ts';
import { createInitiative } from '../src/store/initiatives.ts';
import { createRepo } from '../src/store/repos.ts';
import { createWorkItem, getWorkItem, updateWorkItem } from '../src/store/work-items.ts';

/** `prs[branch]` is what `gh pr list --head <branch>` prints; a missing branch makes gh fail. */
function setup(prs: Record<string, GhPr[]>) {
  const db = openDb(':memory:');
  createInitiative(db, { id: 'i', slug: 'i', name: 'i', description: '', cwd: '/', order: 0 });
  createFeature(db, { id: 'f', initiativeId: 'i', name: 'f', description: '', order: 0 });
  createRepo(db, { id: 'r', path: '/src/app', remoteUrl: null, defaultBranch: 'main', label: 'app' });
  const calls: { args: string[]; cwd: string }[] = [];
  let gate: Promise<void> | undefined;
  const gh: GhRunner = async (args, cwd) => {
    calls.push({ args, cwd });
    await gate;
    const branch = args[args.indexOf('--head') + 1] ?? '';
    const list = prs[branch];
    if (!list) throw new Error(`no PRs for ${branch}`);
    return JSON.stringify(list);
  };
  let changes = 0;
  const poller = new PrPoller(db, gh, () => changes++);
  return {
    db,
    poller,
    calls,
    changes: () => changes,
    hold: () => {
      let release = () => {};
      gate = new Promise((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}

const open: GhPr = {
  number: 7,
  url: 'https://github.com/o/r/pull/7',
  state: 'OPEN',
  isDraft: false,
  reviewDecision: '',
  reviewRequests: [],
  latestReviews: [{ state: 'APPROVED' }],
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PrPoller', () => {
  it('lists the branch’s PRs in the repo folder and stores the state', async () => {
    const { db, poller, calls, changes } = setup({ 'feat/x': [open] });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'feat/x' });
    await poller.pollAll();
    expect(calls).toEqual([
      {
        args: [
          'pr',
          'list',
          '--head',
          'feat/x',
          '--state',
          'all',
          '--limit',
          '20',
          '--json',
          'number,url,state,isDraft,reviewDecision,reviewRequests,latestReviews',
        ],
        cwd: '/src/app',
      },
    ]);
    expect(getWorkItem(db, 'w')).toMatchObject({ prNumber: 7, prUrl: open.url, prState: 'approved' });
    expect(getWorkItem(db, 'w')?.prCheckedAt).not.toBeNull();
    expect(changes()).toBe(1);
    await poller.pollAll();
    expect(changes()).toBe(1);
  });

  it('records the check but changes nothing when the branch has no PR yet', async () => {
    const { db, poller, changes } = setup({ b: [] });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await poller.pollAll();
    expect(getWorkItem(db, 'w')).toMatchObject({ prNumber: null, prState: null });
    expect(getWorkItem(db, 'w')?.prCheckedAt).not.toBeNull();
    expect(changes()).toBe(0);
  });

  it('never checks merged PRs again, but keeps checking closed ones for a new PR', async () => {
    const { db, poller, calls } = setup({ c: [{ ...open, number: 9 }] });
    createWorkItem(db, { id: 'm', featureId: 'f', repoId: 'r', branch: 'm' });
    createWorkItem(db, { id: 'c', featureId: 'f', repoId: 'r', branch: 'c' });
    updateWorkItem(db, 'm', { prState: 'merged' });
    updateWorkItem(db, 'c', { prState: 'closed', prNumber: 8 });
    await poller.pollAll();
    expect(calls.map((c) => c.args[3])).toEqual(['c']);
    expect(getWorkItem(db, 'c')).toMatchObject({ prNumber: 9, prState: 'approved' });
  });

  it('logs a failing gh and leaves the work item as it was', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db, poller, changes } = setup({});
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await poller.pollAll();
    expect(getWorkItem(db, 'w')).toMatchObject({ prState: null, prCheckedAt: null });
    expect(errors).toHaveBeenCalledWith('PR check failed for b:', 'no PRs for b');
    expect(changes()).toBe(0);
  });

  it('refreshes one work item on demand', async () => {
    const { db, poller, changes } = setup({ b: [{ ...open, state: 'MERGED' }], other: [] });
    createWorkItem(db, { id: 'other', featureId: 'f', repoId: 'r', branch: 'other' });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    expect(await poller.refresh('w')).toMatchObject({ id: 'w', prState: 'merged' });
    expect(changes()).toBe(1);
    expect(await poller.refresh('nope')).toBeUndefined();
  });

  it('runs one pass at a time', async () => {
    const { db, poller, calls } = setup({ b: [] });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await Promise.all([poller.pollAll(), poller.pollAll()]);
    expect(calls).toHaveLength(1);
    await poller.pollAll();
    expect(calls).toHaveLength(2);
  });

  it('polls on start and then every interval; 0 turns it off', async () => {
    vi.useFakeTimers();
    const { db, poller, calls } = setup({ b: [] });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    poller.start(0);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(calls).toHaveLength(0);
    poller.start(5);
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    poller.stop();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(calls).toHaveLength(2);
  });

  it('drops an answer that arrives after stop, and checks nothing more', async () => {
    const { db, poller, calls, changes, hold } = setup({ a: [open], b: [open] });
    createWorkItem(db, { id: 'a', featureId: 'f', repoId: 'r', branch: 'a' });
    createWorkItem(db, { id: 'b', featureId: 'f', repoId: 'r', branch: 'b' });
    const release = hold();
    const pass = poller.pollAll();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    poller.stop();
    release();
    await pass;
    expect(calls).toHaveLength(1);
    expect(getWorkItem(db, 'a')?.prCheckedAt).toBeNull();
    expect(changes()).toBe(0);
  });

  it('logs a pass that fails outright instead of crashing', async () => {
    vi.useFakeTimers();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db, poller } = setup({});
    db.run('pragma foreign_keys = off');
    db.run('drop table work_items');
    poller.start(5);
    await vi.advanceTimersByTimeAsync(0);
    expect(errors).toHaveBeenCalledWith('PR polling failed:', expect.any(Error));
    poller.stop();
  });

  it('announces a change when only the review state, number or URL moved', async () => {
    const prs: Record<string, GhPr[]> = { b: [open] };
    const { db, poller, changes } = setup(prs);
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await poller.pollAll();
    expect(changes()).toBe(1);
    prs.b = [{ ...open, latestReviews: [{ state: 'CHANGES_REQUESTED' }] }];
    await poller.pollAll();
    expect(changes()).toBe(2);
    prs.b = [{ ...open, latestReviews: [{ state: 'CHANGES_REQUESTED' }], url: `${open.url}#moved` }];
    await poller.pollAll();
    expect(changes()).toBe(3);
    prs.b = [{ ...open, latestReviews: [{ state: 'CHANGES_REQUESTED' }], url: `${open.url}#moved`, number: 8 }];
    await poller.pollAll();
    expect(changes()).toBe(4);
    expect(getWorkItem(db, 'w')).toMatchObject({ prNumber: 8, prState: 'changes_requested' });
  });

  it('skips a work item whose repo is gone', async () => {
    const { db, poller, calls } = setup({});
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    db.run('pragma foreign_keys = off');
    db.run(`delete from repos where id = 'r'`);
    await poller.pollAll();
    expect(calls).toEqual([]);
  });
});
