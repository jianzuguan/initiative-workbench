import { sql } from 'drizzle-orm';
import { type AnySQLiteColumn, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  engine: text('engine').notNull(),
  engineSessionId: text('engine_session_id'),
  title: text('title').notNull(),
  cwd: text('cwd').notNull(),
  status: text('status').notNull(),
  createdAt: text('created_at').notNull().default(now),
  closedAt: text('closed_at'),
  /** All null = "Unsorted". */
  initiativeId: text('initiative_id').references((): AnySQLiteColumn => initiatives.id),
  groupId: text('group_id').references((): AnySQLiteColumn => groups.id),
  featureId: text('feature_id').references((): AnySQLiteColumn => features.id),
  workItemId: text('work_item_id').references((): AnySQLiteColumn => workItems.id),
  directionId: text('direction_id').references((): AnySQLiteColumn => directions.id),
  order: integer('order').notNull().default(0),
  /** main = started on its own; branch / temp = forked from `parentSessionId` (temp: a throwaway side question). */
  kind: text('kind').notNull().default('main'),
  parentSessionId: text('parent_session_id').references((): AnySQLiteColumn => sessions.id),
  archivedAt: text('archived_at'),
});

export const initiatives = sqliteTable('initiatives', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  order: integer('order').notNull().default(0),
  cwd: text('cwd').notNull(),
  createdAt: text('created_at').notNull().default(now),
  archivedAt: text('archived_at'),
});

/** One of several ways an initiative might go, holding its own features and sessions. */
export const directions = sqliteTable('directions', {
  id: text('id').primaryKey(),
  initiativeId: text('initiative_id')
    .notNull()
    .references(() => initiatives.id),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  /** exploring, chosen or dropped. */
  state: text('state').notNull().default('exploring'),
  order: integer('order').notNull().default(0),
  createdAt: text('created_at').notNull().default(now),
  archivedAt: text('archived_at'),
});

export const groups = sqliteTable('groups', {
  id: text('id').primaryKey(),
  initiativeId: text('initiative_id')
    .notNull()
    .references(() => initiatives.id),
  parentGroupId: text('parent_group_id').references((): AnySQLiteColumn => groups.id),
  name: text('name').notNull(),
  order: integer('order').notNull().default(0),
  archivedAt: text('archived_at'),
});

export const features = sqliteTable('features', {
  id: text('id').primaryKey(),
  initiativeId: text('initiative_id')
    .notNull()
    .references(() => initiatives.id),
  /** Null: directly under the initiative. */
  directionId: text('direction_id').references((): AnySQLiteColumn => directions.id),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  order: integer('order').notNull().default(0),
  /** Null means the status is derived (see organization/feature-status.ts). */
  statusOverride: text('status_override'),
  createdAt: text('created_at').notNull().default(now),
  closedAt: text('closed_at'),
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

/** One branch (and its PR) that delivers part of a feature. */
export const workItems = sqliteTable('work_items', {
  id: text('id').primaryKey(),
  featureId: text('feature_id')
    .notNull()
    .references(() => features.id),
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
  (t) => [primaryKey({ columns: [t.sessionId, t.worktreeId] })],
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
  (t) => [uniqueIndex('inbox_items_dedupe').on(t.dedupeKey)],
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
