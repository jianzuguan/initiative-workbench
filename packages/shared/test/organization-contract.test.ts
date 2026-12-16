import { describe, expect, it } from 'vitest';
import {
  CreateDirectionRequest,
  CreateFeatureRequest,
  CreateGroupRequest,
  CreateInitiativeRequest,
  CreateRepoRequest,
  CreateWorktreeRequest,
  Direction,
  DirectionState,
  Feature,
  FeatureStatus,
  MoveRequest,
  PrState,
  Repo,
  UpdateDirectionRequest,
  UpdateFeatureRequest,
  UpdateGroupRequest,
  UpdateInitiativeRequest,
  WorkItem,
  Worktree,
} from '../src/index.ts';

const ok = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('organization contract', () => {
  it('names every feature and PR state, most urgent feature status first', () => {
    expect(FeatureStatus.options).toEqual(['needs_input', 'working', 'pr_ready', 'in_review', 'merged', 'planned']);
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

  it('names the direction states and checks direction requests', () => {
    expect(DirectionState.options).toEqual(['exploring', 'chosen', 'dropped']);
    expect(CreateDirectionRequest.parse({ initiativeId: 'i', name: ' Try GraphQL ' }).name).toBe('Try GraphQL');
    expect(ok(CreateDirectionRequest, { initiativeId: 'i', name: 'n', description: 'x'.repeat(5001) })).toBe(false);
    expect(ok(CreateDirectionRequest, { name: 'n' })).toBe(false);
    expect(ok(UpdateDirectionRequest, { state: 'dropped' })).toBe(true);
    expect(ok(UpdateDirectionRequest, { state: 'maybe' })).toBe(false);
    expect(ok(UpdateDirectionRequest, { name: '' })).toBe(false);
    expect(ok(CreateFeatureRequest, { initiativeId: 'i', directionId: 'd', name: 'n' })).toBe(true);
    expect(ok(MoveRequest, { kind: 'direction', id: 'd', index: 0 })).toBe(true);
  });

  it('requires every field of the stored rows', () => {
    const feature = {
      id: 'f',
      initiativeId: 'i',
      directionId: null,
      name: 'n',
      description: '',
      order: 0,
      statusOverride: null,
      createdAt: 't',
      closedAt: null,
    };
    const direction = {
      id: 'd',
      initiativeId: 'i',
      name: 'n',
      description: '',
      state: 'chosen',
      order: 0,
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
      featureId: 'f',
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
      [Feature, feature],
      [Direction, direction],
      [Repo, repo],
      [Worktree, worktree],
      [WorkItem, workItem],
    ] as const) {
      expect(schema.parse(row)).toEqual(row);
      expect(ok(schema, { ...row, id: undefined })).toBe(false);
    }
  });

  it('trims names and bounds names and descriptions', () => {
    expect(CreateInitiativeRequest.parse({ name: '  Ship it  ' }).name).toBe('Ship it');
    expect(ok(CreateInitiativeRequest, { name: '   ' })).toBe(false);
    expect(ok(CreateInitiativeRequest, { name: 'x'.repeat(200) })).toBe(true);
    expect(ok(CreateInitiativeRequest, { name: 'x'.repeat(201) })).toBe(false);
    expect(ok(CreateInitiativeRequest, { name: 'n', description: 'x'.repeat(5000) })).toBe(true);
    expect(ok(CreateInitiativeRequest, { name: 'n', description: 'x'.repeat(5001) })).toBe(false);
    expect(ok(CreateInitiativeRequest, {})).toBe(false);
  });

  it('accepts only kebab-case slugs up to 80 characters', () => {
    for (const slug of ['a', 'a1', 'ship-it', 'a-b-c', 'x'.repeat(80)]) {
      expect(ok(CreateInitiativeRequest, { name: 'n', slug }), slug).toBe(true);
    }
    for (const slug of ['', '-a', 'a-', 'a--b', 'Ship', 'a b', 'a_b', '!a', 'a!', 'a-!', 'x'.repeat(81)]) {
      expect(ok(CreateInitiativeRequest, { name: 'n', slug }), slug).toBe(false);
    }
  });

  it('requires absolute paths', () => {
    expect(ok(CreateInitiativeRequest, { name: 'n', cwd: '/a' })).toBe(true);
    expect(ok(CreateInitiativeRequest, { name: 'n', cwd: 'a/' })).toBe(false);
    expect(ok(UpdateInitiativeRequest, { cwd: '/a' })).toBe(true);
    expect(ok(UpdateInitiativeRequest, { cwd: 'a/' })).toBe(false);
    expect(ok(UpdateInitiativeRequest, { name: '' })).toBe(false);
    expect(ok(CreateRepoRequest, { path: '/r' })).toBe(true);
    expect(ok(CreateRepoRequest, { path: 'r/' })).toBe(false);
    expect(ok(CreateWorktreeRequest, { repoId: 'r', path: '/w', branch: 'b' })).toBe(true);
    expect(ok(CreateWorktreeRequest, { repoId: 'r', path: 'w/', branch: 'b' })).toBe(false);
  });

  it('validates group and feature requests', () => {
    expect(CreateGroupRequest.parse({ initiativeId: 'i', name: 'g' })).toEqual({ initiativeId: 'i', name: 'g' });
    expect(ok(CreateGroupRequest, { name: 'g' })).toBe(false);
    expect(ok(UpdateGroupRequest, { name: '' })).toBe(false);
    expect(UpdateGroupRequest.parse({ name: ' g ' })).toEqual({ name: 'g' });
    expect(CreateFeatureRequest.parse({ initiativeId: 'i', name: 'f' })).toEqual({ initiativeId: 'i', name: 'f' });
    expect(ok(CreateFeatureRequest, { name: 'f' })).toBe(false);
    expect(UpdateFeatureRequest.parse({ statusOverride: null, closed: true })).toEqual({
      statusOverride: null,
      closed: true,
    });
    expect(ok(UpdateFeatureRequest, { name: '' })).toBe(false);
  });

  it('moves only known kinds', () => {
    for (const kind of ['initiative', 'group', 'feature', 'session']) {
      expect(MoveRequest.parse({ kind, id: 'x', index: 0 }).kind).toBe(kind);
    }
    expect(ok(MoveRequest, { kind: 'session', id: 'x', index: -1 })).toBe(false);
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
