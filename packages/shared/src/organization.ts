import { z } from 'zod';
import { Session } from './domain.ts';
import { SessionStatus } from './events.ts';

export const Initiative = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  order: z.number().int(),
  cwd: z.string(),
  createdAt: z.string(),
  archivedAt: z.string().nullable(),
});
export type Initiative = z.infer<typeof Initiative>;

/** exploring: being tried; chosen: the way forward; dropped: kept for the record, dimmed. */
export const DirectionState = z.enum(['exploring', 'chosen', 'dropped']);
export type DirectionState = z.infer<typeof DirectionState>;

/** One of several ways an initiative might go. An initiative with one way needs none. */
export const Direction = z.object({
  id: z.string(),
  initiativeId: z.string(),
  name: z.string(),
  description: z.string(),
  state: DirectionState,
  order: z.number().int(),
  createdAt: z.string(),
  archivedAt: z.string().nullable(),
});
export type Direction = z.infer<typeof Direction>;

export const Group = z.object({
  id: z.string(),
  initiativeId: z.string(),
  parentGroupId: z.string().nullable(),
  name: z.string(),
  order: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type Group = z.infer<typeof Group>;

/** Feature status, most urgent first. See docs/PLAN.md §1.1. */
export const FeatureStatus = z.enum(['needs_input', 'working', 'pr_ready', 'in_review', 'merged', 'planned']);
export type FeatureStatus = z.infer<typeof FeatureStatus>;

export const Feature = z.object({
  id: z.string(),
  initiativeId: z.string(),
  /** Null: directly under the initiative. */
  directionId: z.string().nullable(),
  name: z.string(),
  description: z.string(),
  order: z.number().int(),
  statusOverride: FeatureStatus.nullable(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
});
export type Feature = z.infer<typeof Feature>;

export const Repo = z.object({
  id: z.string(),
  path: z.string(),
  remoteUrl: z.string().nullable(),
  defaultBranch: z.string(),
  label: z.string(),
});
export type Repo = z.infer<typeof Repo>;

export const Worktree = z.object({
  id: z.string(),
  repoId: z.string(),
  path: z.string(),
  branch: z.string(),
  label: z.string(),
  createdByApp: z.boolean(),
  createdAt: z.string(),
  removedAt: z.string().nullable(),
});
export type Worktree = z.infer<typeof Worktree>;

export const PrState = z.enum([
  'draft',
  'open',
  'review_requested',
  'changes_requested',
  'approved',
  'merged',
  'closed',
]);
export type PrState = z.infer<typeof PrState>;

export const WorkItem = z.object({
  id: z.string(),
  featureId: z.string(),
  repoId: z.string(),
  worktreeId: z.string().nullable(),
  branch: z.string(),
  stackedOnWorkItemId: z.string().nullable(),
  prNumber: z.number().int().nullable(),
  prUrl: z.string().nullable(),
  prState: PrState.nullable(),
  prCheckedAt: z.string().nullable(),
  order: z.number().int(),
});
export type WorkItem = z.infer<typeof WorkItem>;

/** Number of sessions in each status under a tree node. Every status is present, zero if none. */
export const StatusCounts = z.record(SessionStatus, z.number().int().nonnegative());
export type StatusCounts = z.infer<typeof StatusCounts>;

export const TreeFeature = z.object({
  feature: Feature,
  status: FeatureStatus,
  counts: StatusCounts,
  workItems: z.array(WorkItem),
  sessions: z.array(Session),
});
export type TreeFeature = z.infer<typeof TreeFeature>;

export const TreeGroup = z.object({
  group: Group,
  counts: StatusCounts,
  get groups() {
    return z.array(TreeGroup);
  },
  sessions: z.array(Session),
});
export type TreeGroup = z.infer<typeof TreeGroup>;

export const TreeDirection = z.object({
  direction: Direction,
  counts: StatusCounts,
  features: z.array(TreeFeature),
  sessions: z.array(Session),
});
export type TreeDirection = z.infer<typeof TreeDirection>;

/**
 * Sessions with a feature sit under it; otherwise under their group; otherwise under their direction;
 * otherwise directly under the initiative. Features sit under their direction, if any.
 */
export const TreeInitiative = z.object({
  initiative: Initiative,
  counts: StatusCounts,
  directions: z.array(TreeDirection),
  groups: z.array(TreeGroup),
  features: z.array(TreeFeature),
  sessions: z.array(Session),
});
export type TreeInitiative = z.infer<typeof TreeInitiative>;

/** `GET /api/tree`. `unsorted` holds sessions that belong to no initiative. */
export const Tree = z.object({
  initiatives: z.array(TreeInitiative),
  unsorted: z.object({ counts: StatusCounts, sessions: z.array(Session) }),
});
export type Tree = z.infer<typeof Tree>;

const Name = z.string().trim().min(1).max(200);
const Description = z.string().max(5000);

export const CreateInitiativeRequest = z.object({
  name: Name,
  /** Derived from the name when omitted. */
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(80)
    .optional(),
  description: Description.optional(),
  /** Absolute path. Defaults to `<data>/initiatives/<slug>`. */
  cwd: z.string().startsWith('/').optional(),
});
export type CreateInitiativeRequest = z.infer<typeof CreateInitiativeRequest>;

export const UpdateInitiativeRequest = z.object({
  name: Name.optional(),
  description: Description.optional(),
  cwd: z.string().startsWith('/').optional(),
});
export type UpdateInitiativeRequest = z.infer<typeof UpdateInitiativeRequest>;

export const CreateGroupRequest = z.object({
  initiativeId: z.string(),
  parentGroupId: z.string().optional(),
  name: Name,
});
export type CreateGroupRequest = z.infer<typeof CreateGroupRequest>;

export const UpdateGroupRequest = z.object({ name: Name.optional() });
export type UpdateGroupRequest = z.infer<typeof UpdateGroupRequest>;

export const CreateDirectionRequest = z.object({
  initiativeId: z.string(),
  name: Name,
  description: Description.optional(),
});
export type CreateDirectionRequest = z.infer<typeof CreateDirectionRequest>;

export const UpdateDirectionRequest = z.object({
  name: Name.optional(),
  description: Description.optional(),
  state: DirectionState.optional(),
});
export type UpdateDirectionRequest = z.infer<typeof UpdateDirectionRequest>;

export const CreateFeatureRequest = z.object({
  initiativeId: z.string(),
  /** A direction of that initiative; omit to put the feature directly under it. */
  directionId: z.string().optional(),
  name: Name,
  description: Description.optional(),
});
export type CreateFeatureRequest = z.infer<typeof CreateFeatureRequest>;

export const UpdateFeatureRequest = z.object({
  name: Name.optional(),
  description: Description.optional(),
  /** null clears the override so the status is derived again. */
  statusOverride: FeatureStatus.nullable().optional(),
  closed: z.boolean().optional(),
});
export type UpdateFeatureRequest = z.infer<typeof UpdateFeatureRequest>;

/**
 * `POST /api/move`: put a node at `index` among its new siblings.
 * `parentId`: for a group, a group or its own initiative; for a feature, its initiative or one of its directions;
 * for a session, an initiative, direction, group or feature, or null for Unsorted. Initiatives have no parent;
 * directions, groups and features stay in their initiative.
 */
export const MoveRequest = z.object({
  kind: z.enum(['initiative', 'direction', 'group', 'feature', 'session']),
  id: z.string(),
  parentId: z.string().nullable().optional(),
  index: z.number().int().nonnegative(),
});
export type MoveRequest = z.infer<typeof MoveRequest>;

export const CreateRepoRequest = z.object({
  path: z.string().startsWith('/'),
  remoteUrl: z.string().optional(),
  defaultBranch: z.string().min(1).default('main'),
  /** Defaults to the folder name. */
  label: z.string().min(1).optional(),
});
export type CreateRepoRequest = z.infer<typeof CreateRepoRequest>;

/** Registers a worktree that already exists on disk. The app never deletes a registered worktree. */
export const CreateWorktreeRequest = z.object({
  repoId: z.string(),
  path: z.string().startsWith('/'),
  branch: z.string().min(1),
  label: z.string().min(1).optional(),
});
export type CreateWorktreeRequest = z.infer<typeof CreateWorktreeRequest>;

/** Ties a branch (and so its PR) in a repo to a feature. The PR state is polled from GitHub. */
export const CreateWorkItemRequest = z.object({
  featureId: z.string(),
  repoId: z.string(),
  branch: z.string().min(1),
  worktreeId: z.string().optional(),
  /** The work item this branch is stacked on, for stacked PRs. */
  stackedOnWorkItemId: z.string().optional(),
});
export type CreateWorkItemRequest = z.infer<typeof CreateWorkItemRequest>;

/** `POST /api/worktrees/:id/close`: `force` deletes the folder even with uncommitted or unpushed work. */
export const CloseWorktreeRequest = z.object({ force: z.boolean().default(false) });
export type CloseWorktreeRequest = z.input<typeof CloseWorktreeRequest>;

/** What closing a worktree would do: which sessions it archives, and whether it deletes the folder. */
export const WorktreeClosePreview = z.object({
  worktree: Worktree,
  /** Only worktrees the app created are deleted; registered ones are just closed. */
  deletesFolder: z.boolean(),
  /** Uncommitted changes or unpushed commits: closing then needs `force`. */
  problems: z.array(z.string()),
  sessions: z.array(z.object({ id: z.string(), title: z.string() })),
});
export type WorktreeClosePreview = z.infer<typeof WorktreeClosePreview>;
