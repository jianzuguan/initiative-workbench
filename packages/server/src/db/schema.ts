import { sql } from 'drizzle-orm';
import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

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
