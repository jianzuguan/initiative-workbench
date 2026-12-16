import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDb } from '../src/db/open.ts';
import { type GhRunner, PrPoller } from '../src/github/pr-poller.ts';
import { createFeature } from '../src/store/features.ts';
import { createInitiative } from '../src/store/initiatives.ts';
import { createRepo } from '../src/store/repos.ts';
import { createWorkItem, getWorkItem, updateWorkItem } from '../src/store/work-items.ts';

function setup(responses: Record<string, unknown>) {
  const db = openDb(':memory:');
  createInitiative(db, { id: 'i', slug: 'i', name: 'i', description: '', cwd: '/', order: 0 });
  createFeature(db, { id: 'f', initiativeId: 'i', name: 'f', description: '', order: 0 });
  createRepo(db, { id: 'r', path: '/src/app', remoteUrl: null, defaultBranch: 'main', label: 'app' });
  const calls: { args: string[]; cwd: string }[] = [];
  const gh: GhRunner = async (args, cwd) => {
    calls.push({ args, cwd });
    const endpoint = args[1] ?? '';
    const match = Object.keys(responses).find((key) => endpoint.includes(key));
    if (!match) throw new Error(`no response for ${endpoint}`);
    return JSON.stringify(responses[match]);
  };
  let changes = 0;
  const poller = new PrPoller(db, gh, () => changes++);
  return { db, poller, calls, changes: () => changes };
}

const open = { number: 7, html_url: 'https://github.com/o/r/pull/7', state: 'open', draft: false, merged_at: null };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('PrPoller', () => {
  it('finds the branch’s PR in the repo folder, reads its reviews, and stores the state', async () => {
    const { db, poller, calls, changes } = setup({
      'pulls?head=': [open],
      'pulls/7/reviews': [{ user: { login: 'a' }, state: 'APPROVED' }],
    });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'feat/x y' });
    await poller.pollAll();
    expect(calls.map((c) => c.cwd)).toEqual(['/src/app', '/src/app']);
    expect(calls[0]?.args).toEqual([
      'api',
      'repos/{owner}/{repo}/pulls?head={owner}%3Afeat%2Fx%20y&state=all&per_page=100',
    ]);
    expect(calls[1]?.args).toEqual(['api', 'repos/{owner}/{repo}/pulls/7/reviews?per_page=100']);
    expect(getWorkItem(db, 'w')).toMatchObject({ prNumber: 7, prUrl: open.html_url, prState: 'approved' });
    expect(getWorkItem(db, 'w')?.prCheckedAt).not.toBeNull();
    expect(changes()).toBe(1);
    await poller.pollAll();
    expect(changes()).toBe(1);
  });

  it('skips reading reviews for closed, merged and draft PRs', async () => {
    const { db, poller, calls } = setup({ 'pulls?head=': [{ ...open, draft: true }] });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await poller.pollAll();
    expect(calls).toHaveLength(1);
    expect(getWorkItem(db, 'w')?.prState).toBe('draft');
  });

  it('records the check but changes nothing when the branch has no PR yet', async () => {
    const { db, poller, changes } = setup({ 'pulls?head=': [] });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await poller.pollAll();
    expect(getWorkItem(db, 'w')).toMatchObject({ prNumber: null, prState: null });
    expect(getWorkItem(db, 'w')?.prCheckedAt).not.toBeNull();
    expect(changes()).toBe(0);
  });

  it('never checks merged or closed PRs again', async () => {
    const { db, poller, calls } = setup({});
    createWorkItem(db, { id: 'm', featureId: 'f', repoId: 'r', branch: 'm' });
    createWorkItem(db, { id: 'c', featureId: 'f', repoId: 'r', branch: 'c' });
    updateWorkItem(db, 'm', { prState: 'merged' });
    updateWorkItem(db, 'c', { prState: 'closed' });
    await poller.pollAll();
    expect(calls).toEqual([]);
  });

  it('logs a failing gh and leaves the work item as it was', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db, poller, changes } = setup({});
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await poller.pollAll();
    expect(getWorkItem(db, 'w')).toMatchObject({ prState: null, prCheckedAt: null });
    expect(errors).toHaveBeenCalledWith('PR check failed for b:', expect.stringContaining('no response'));
    expect(changes()).toBe(0);
  });

  it('refreshes one work item on demand', async () => {
    const { db, poller, changes } = setup({ 'pulls?head=': [{ ...open, state: 'closed', merged_at: 't' }] });
    createWorkItem(db, { id: 'other', featureId: 'f', repoId: 'r', branch: 'other' });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    expect(await poller.refresh('w')).toMatchObject({ id: 'w', prState: 'merged' });
    expect(changes()).toBe(1);
    expect(await poller.refresh('nope')).toBeUndefined();
  });

  it('runs one pass at a time', async () => {
    const { db, poller, calls } = setup({ 'pulls?head=': [] });
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await Promise.all([poller.pollAll(), poller.pollAll()]);
    expect(calls).toHaveLength(1);
    await poller.pollAll();
    expect(calls).toHaveLength(2);
  });

  it('polls on start and then every interval; 0 turns it off', async () => {
    vi.useFakeTimers();
    const { db, poller, calls } = setup({ 'pulls?head=': [] });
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

  it('announces a change when only the review state, number or URL moved', async () => {
    const responses: Record<string, unknown> = {
      'pulls?head=': [open],
      'pulls/7/reviews': [{ user: { login: 'a' }, state: 'APPROVED' }],
    };
    const { db, poller, changes } = setup(responses);
    createWorkItem(db, { id: 'w', featureId: 'f', repoId: 'r', branch: 'b' });
    await poller.pollAll();
    expect(changes()).toBe(1);
    responses['pulls/7/reviews'] = [{ user: { login: 'a' }, state: 'CHANGES_REQUESTED' }];
    await poller.pollAll();
    expect(changes()).toBe(2);
    responses['pulls?head='] = [{ ...open, html_url: 'https://github.com/o/r/pull/7#moved' }];
    await poller.pollAll();
    expect(changes()).toBe(3);
    responses['pulls?head='] = [{ ...open, number: 8 }];
    responses['pulls/8/reviews'] = [{ user: { login: 'a' }, state: 'CHANGES_REQUESTED' }];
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
