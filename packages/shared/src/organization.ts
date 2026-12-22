import { z } from 'zod';
import { Session } from './domain.ts';
import { SessionStatus } from './events.ts';

/**
 * A generic node of the tree: a name and children. Chats and terminals (sessions) and git branches (work items)
 * sit under nodes; nodes sit under nodes or sessions. See docs/GLOSSARY.md.
 */
export const Node = z.object({
  id: z.string(),
  /** The node or session this one sits under; null at the top. */
  parentId: z.string().nullable(),
  name: z.string(),
  order: z.number().int(),
  /** Working folder for the chats and terminals under it; null = the nearest ancestor's (or the default). */
  cwd: z.string().nullable(),
  /** The terminal session this node was turned into; null for a plain node (also once that session is archived). */
  terminalId: z.string().nullable(),
  createdAt: z.string(),
  archivedAt: z.string().nullable(),
});
export type Node = z.infer<typeof Node>;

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
  /** The node the branch is tracked under. */
  nodeId: z.string(),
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

/**
 * One entry of `GET /api/tree`: a node or a session, its roll-up counts, the git branches tracked on it (nodes only),
 * and its children. Children: nodes first, then sessions, each in their own order.
 */
export const TreeNode = z.object({
  kind: z.enum(['node', 'session']),
  /** Set when `kind` is `node`. */
  node: Node.optional(),
  /** Set when `kind` is `session`, and on a node turned into a terminal: the terminal it opens. */
  session: Session.optional(),
  counts: StatusCounts,
  workItems: z.array(WorkItem),
  get children() {
    return z.array(TreeNode);
  },
});
export type TreeNode = z.infer<typeof TreeNode>;

/** `GET /api/tree`. `unsorted` holds sessions under no node, and those whose node was archived. */
export const Tree = z.object({
  nodes: z.array(TreeNode),
  unsorted: z.object({ counts: StatusCounts, sessions: z.array(TreeNode) }),
});
export type Tree = z.infer<typeof Tree>;

const Name = z.string().trim().min(1).max(200);

export const CreateNodeRequest = z.object({
  name: Name,
  /** A node or session to put it under; omit for the top level. */
  parentId: z.string().optional(),
});
export type CreateNodeRequest = z.infer<typeof CreateNodeRequest>;

export const UpdateNodeRequest = z.object({
  name: Name.optional(),
  /** Absolute path, or null to use the nearest ancestor's folder. */
  cwd: z.string().startsWith('/').nullable().optional(),
});
export type UpdateNodeRequest = z.infer<typeof UpdateNodeRequest>;

/**
 * `POST /api/move`: put a node or session under `parentId` (a node, a session, or null for the top level / Unsorted)
 * at `index` among its siblings of the same kind. Omit `parentId` to only reorder. Nothing moves inside itself.
 */
export const MoveRequest = z.object({
  kind: z.enum(['node', 'session']),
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

/** Ties a branch (and so its PR) in a repo to a node. The PR state is polled from GitHub. */
export const CreateWorkItemRequest = z.object({
  nodeId: z.string(),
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
