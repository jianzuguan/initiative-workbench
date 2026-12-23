import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

/**
 * One entry of the tree: a name and children, and at most one chat or terminal (the `sessions` row with the same id).
 * Everything in the tree is a node; nothing else has a place in it.
 */
export const nodes = sqliteTable(
  'nodes',
  {
    id: text('id').primaryKey(),
    /** The node this one sits under; null at the top. */
    parentId: text('parent_id'),
    name: text('name').notNull(),
    order: integer('order').notNull().default(0),
    /** The working folder for chats under it; null = the nearest ancestor's. */
    cwd: text('cwd'),
    createdAt: text('created_at').notNull().default(now),
    archivedAt: text('archived_at'),
  },
  (t) => [index('nodes_parent').on(t.parentId)],
);

/** The chat or terminal a node holds. Its id is the node's id, so a node has one at most and none exists without a node. */
export const sessions = sqliteTable('sessions', {
  id: text('id')
    .primaryKey()
    .references(() => nodes.id),
  engine: text('engine').notNull(),
  /** The Claude Code session id: the chat's conversation, or the last one Claude Code ran in the terminal. */
  engineSessionId: text('engine_session_id'),
  cwd: text('cwd').notNull(),
  status: text('status').notNull(),
  createdAt: text('created_at').notNull().default(now),
  workItemId: text('work_item_id').references((): AnySQLiteColumn => workItems.id),
  /** main = started on its own; branch / temp = forked from another chat (temp: a throwaway side question); research. */
  kind: text('kind').notNull().default('main'),
  /** The chat a fork was made from, wherever either of them sits in the tree now. */
  forkedFromId: text('forked_from_id'),
  /** A fork's history up to this seq is read from that chat rather than copied (store/events.ts). */
  forkedFromSeq: integer('forked_from_seq'),
  /** What the node holds: a `chat`, or a `terminal` (a shell, perhaps with Claude Code running in it). */
  view: text('view').notNull().default('chat'),
  /**
   * While it is a terminal with a conversation: the id of the last transcript message the chat already had
   * ('' for none), so turning it into a chat brings in only what was typed in the terminal. Null otherwise.
   */
  terminalMark: text('terminal_mark'),
});

/** A main checkout the app knows about. */
export const repos = sqliteTable('repos', {
  id: text('id').primaryKey(),
  path: text('path').notNull().unique(),
  remoteUrl: text('remote_url'),
  defaultBranch: text('default_branch').notNull(),
  label: text('label').notNull(),
});

/** `createdByApp` decides whether cleanup may delete the folder; registered worktrees are never deleted. */
export const worktrees = sqliteTable('worktrees', {
  id: text('id').primaryKey(),
  repoId: text('repo_id')
    .notNull()
    .references(() => repos.id),
  path: text('path').notNull().unique(),
  branch: text('branch').notNull(),
  label: text('label').notNull(),
  createdByApp: integer('created_by_app', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull().default(now),
  removedAt: text('removed_at'),
});

/** A git branch (and its PR) tracked under a node. */
export const workItems = sqliteTable('work_items', {
  id: text('id').primaryKey(),
  /** The node the branch is tracked under. */
  nodeId: text('node_id')
    .notNull()
    .references((): AnySQLiteColumn => nodes.id),
  repoId: text('repo_id')
    .notNull()
    .references(() => repos.id),
  worktreeId: text('worktree_id').references(() => worktrees.id),
  branch: text('branch').notNull(),
  stackedOnWorkItemId: text('stacked_on_work_item_id').references((): AnySQLiteColumn => workItems.id),
  prNumber: integer('pr_number'),
  prUrl: text('pr_url'),
  prState: text('pr_state'),
  prCheckedAt: text('pr_checked_at'),
  order: integer('order').notNull().default(0),
});

/** Engine messages exactly as received, so they can be re-normalized later. */
export const rawEvents = sqliteTable('raw_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sessionId: text('session_id')
    .notNull()
    .references(() => sessions.id),
  engine: text('engine').notNull(),
  rawJson: text('raw_json').notNull(),
  createdAt: text('created_at').notNull().default(now),
});

/** Normalized events. One raw event yields zero or more of these. */
export const events = sqliteTable(
  'events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id),
    seq: integer('seq').notNull(),
    rawEventId: integer('raw_event_id').references(() => rawEvents.id),
    type: text('type').notNull(),
    bodyJson: text('body_json').notNull(),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('events_session_seq').on(t.sessionId, t.seq)],
);

export const sessionWorktrees = sqliteTable(
  'session_worktrees',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id),
    worktreeId: text('worktree_id')
      .notNull()
      .references(() => worktrees.id),
  },
  // The key serves lookups by session; closing a workspace looks sessions up by worktree.
  (t) => [primaryKey({ columns: [t.sessionId, t.worktreeId] }), index('session_worktrees_worktree').on(t.worktreeId)],
);

/** Things waiting for the user (docs/PLAN.md §1). One open item per dedupe key. */
export const inboxItems = sqliteTable(
  'inbox_items',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => sessions.id),
    /** The event that raised it. */
    eventSeq: integer('event_seq'),
    type: text('type').notNull(),
    dedupeKey: text('dedupe_key').notNull(),
    summary: text('summary').notNull(),
    payloadJson: text('payload_json').notNull(),
    state: text('state').notNull().default('open'),
    snoozedUntil: text('snoozed_until'),
    createdAt: text('created_at').notNull().default(now),
    resolvedAt: text('resolved_at'),
    /** A side session started with "research this", whose answer shows on the card. */
    researchSessionId: text('research_session_id').references((): AnySQLiteColumn => sessions.id),
    /** answered, done, cancelled (the request went away), expired (its process ended). */
    resolution: text('resolution'),
  },
  // By session: every engine stop expires that session's requests.
  (t) => [uniqueIndex('inbox_items_dedupe').on(t.dedupeKey), index('inbox_items_session').on(t.sessionId)],
);

/** A passing idea, captured quickly and reviewed later (docs/PLAN.md §1, M6). */
export const ideas = sqliteTable('ideas', {
  id: text('id').primaryKey(),
  /** The version kept (cleaned up, if it was spoken). */
  text: text('text').notNull(),
  rawTranscript: text('raw_transcript'),
  /** voice or typed. */
  source: text('source').notNull(),
  /** new, picked_up or discarded. */
  state: text('state').notNull().default('new'),
  pickedUpBySessionId: text('picked_up_by_session_id').references((): AnySQLiteColumn => sessions.id),
  createdAt: text('created_at').notNull().default(now),
  reviewedAt: text('reviewed_at'),
});

/** Words whisper should expect and the tidy-up should spell this way (names, jargon). */
export const vocabularyTerms = sqliteTable('vocabulary_terms', {
  id: text('id').primaryKey(),
  term: text('term').notNull().unique(),
  /** Optional note on how it sounds or what it means. */
  hint: text('hint'),
});

/** Prompt templates: one-click text for the composer (Wrap up, Review…). Inserted, never sent on their own. */
export const promptTemplates = sqliteTable('prompt_templates', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  text: text('text').notNull(),
  position: integer('position').notNull(),
});

/** App-wide settings as key → JSON value (e.g. `terminalStartFolder`). A missing key means the default. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
});
