import { describe, expect, it } from 'vitest';
import {
  CreateNodeRequest,
  CreateRepoRequest,
  CreateWorkItemRequest,
  CreateWorktreeRequest,
  MoveRequest,
  Node,
  PrState,
  Repo,
  UpdateNodeRequest,
  WorkItem,
  Worktree,
} from '../src/index.ts';

const ok = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('organization contract', () => {
  it('names every PR state', () => {
    expect(PrState.options).toEqual([
      'draft',
      'open',
      'review_requested',
      'changes_requested',
      'approved',
      'merged',
      'closed',
    ]);
  });

  it('requires every field of the stored rows', () => {
    const node = {
      id: 'n',
      parentId: null,
      name: 'n',
      order: 0,
      cwd: null,
      terminalId: null,
      createdAt: 't',
      archivedAt: null,
    };
    const repo = { id: 'r', path: '/r', remoteUrl: null, defaultBranch: 'main', label: 'r' };
    const worktree = {
      id: 'w',
      repoId: 'r',
      path: '/w',
      branch: 'b',
      label: 'w',
      createdByApp: false,
      createdAt: 't',
      removedAt: null,
    };
    const workItem = {
      id: 'wi',
      nodeId: 'n',
      repoId: 'r',
      worktreeId: null,
      branch: 'b',
      stackedOnWorkItemId: null,
      prNumber: null,
      prUrl: null,
      prState: null,
      prCheckedAt: null,
      order: 0,
    };
    for (const [schema, row] of [
      [Node, node],
      [Repo, repo],
      [Worktree, worktree],
      [WorkItem, workItem],
    ] as const) {
      expect(schema.parse(row)).toEqual(row);
      expect(ok(schema, { ...row, id: undefined })).toBe(false);
    }
  });

  it('trims and bounds node names', () => {
    expect(CreateNodeRequest.parse({ name: '  Ship it  ' })).toEqual({ name: 'Ship it' });
    expect(CreateNodeRequest.parse({ name: 'n', parentId: 'p' })).toEqual({ name: 'n', parentId: 'p' });
    expect(ok(CreateNodeRequest, { name: '   ' })).toBe(false);
    expect(ok(CreateNodeRequest, { name: 'x'.repeat(200) })).toBe(true);
    expect(ok(CreateNodeRequest, { name: 'x'.repeat(201) })).toBe(false);
    expect(ok(CreateNodeRequest, {})).toBe(false);
    expect(UpdateNodeRequest.parse({ name: ' g ' })).toEqual({ name: 'g' });
    expect(ok(UpdateNodeRequest, { name: '' })).toBe(false);
  });

  it('requires absolute paths', () => {
    expect(ok(UpdateNodeRequest, { cwd: '/a' })).toBe(true);
    expect(ok(UpdateNodeRequest, { cwd: null })).toBe(true);
    expect(ok(UpdateNodeRequest, { cwd: 'a/' })).toBe(false);
    expect(ok(CreateRepoRequest, { path: '/r' })).toBe(true);
    expect(ok(CreateRepoRequest, { path: 'r/' })).toBe(false);
    expect(ok(CreateWorktreeRequest, { repoId: 'r', path: '/w', branch: 'b' })).toBe(true);
    expect(ok(CreateWorktreeRequest, { repoId: 'r', path: 'w/', branch: 'b' })).toBe(false);
  });

  it('moves only nodes and sessions', () => {
    for (const kind of ['node', 'session']) {
      expect(MoveRequest.parse({ kind, id: 'x', index: 0 }).kind).toBe(kind);
    }
    for (const kind of ['initiative', 'group', 'feature', 'direction']) {
      expect(ok(MoveRequest, { kind, id: 'x', index: 0 })).toBe(false);
    }
    expect(ok(MoveRequest, { kind: 'session', id: 'x', index: -1 })).toBe(false);
  });

  it('puts a branch on a node', () => {
    expect(ok(CreateWorkItemRequest, { nodeId: 'n', repoId: 'r', branch: 'b' })).toBe(true);
    expect(ok(CreateWorkItemRequest, { repoId: 'r', branch: 'b' })).toBe(false);
    expect(ok(CreateWorkItemRequest, { nodeId: 'n', repoId: 'r', branch: '' })).toBe(false);
  });

  it('defaults a repo to main and rejects empty branches and labels', () => {
    expect(CreateRepoRequest.parse({ path: '/r' })).toEqual({ path: '/r', defaultBranch: 'main' });
    expect(ok(CreateRepoRequest, { path: '/r', defaultBranch: '' })).toBe(false);
    expect(ok(CreateRepoRequest, { path: '/r', defaultBranch: 'develop' })).toBe(true);
    expect(ok(CreateRepoRequest, { path: '/r', label: '' })).toBe(false);
    expect(ok(CreateRepoRequest, { path: '/r', label: 'long label' })).toBe(true);
    expect(ok(CreateWorktreeRequest, { repoId: 'r', path: '/w', branch: '' })).toBe(false);
    expect(ok(CreateWorktreeRequest, { repoId: 'r', path: '/w', branch: 'feature/x' })).toBe(true);
    expect(ok(CreateWorktreeRequest, { repoId: 'r', path: '/w', branch: 'b', label: '' })).toBe(false);
    expect(ok(CreateWorktreeRequest, { repoId: 'r', path: '/w', branch: 'b', label: 'long label' })).toBe(true);
  });
});
