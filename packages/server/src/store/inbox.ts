import { randomUUID } from 'node:crypto';
import type { InboxItem, InboxItemType, InboxPayload } from '@iw/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { inboxItems, sessions } from '../db/schema.ts';
import type { InboxChange } from '../inbox/rules.ts';

type Row = typeof inboxItems.$inferSelect;

const toItem = (row: Row): InboxItem => ({
  id: row.id,
  sessionId: row.sessionId,
  type: row.type as InboxItemType,
  summary: row.summary,
  payload: JSON.parse(row.payloadJson) as InboxPayload,
  state: row.state as InboxItem['state'],
  snoozedUntil: row.snoozedUntil,
  createdAt: row.createdAt,
});

const REQUESTS = ['question', 'permission'];
const LIVE = ['open', 'snoozed'];

/** Applies one session's inbox changes in a transaction. Returns whether anything changed. */
export function applyInboxChanges(db: Db, sessionId: string, changes: InboxChange[], now: string): boolean {
  if (!changes.length) return false;
  return db.transaction(() => {
    let changed = false;
    for (const change of changes) {
      if (change.op === 'open') {
        const values = {
          sessionId,
          eventSeq: change.eventSeq,
          type: change.type,
          summary: change.summary,
          payloadJson: JSON.stringify(change.payload),
          state: 'open',
          snoozedUntil: null,
          createdAt: now,
          resolvedAt: null,
          resolution: null,
        };
        // A dedupe key names one item: raising it again reopens it (a new turn to review).
        db.insert(inboxItems)
          .values({ id: randomUUID(), dedupeKey: change.dedupeKey, ...values })
          .onConflictDoUpdate({ target: inboxItems.dedupeKey, set: values })
          .run();
        changed = true;
      } else {
        const which =
          change.op === 'close'
            ? eq(inboxItems.dedupeKey, change.dedupeKey)
            : and(eq(inboxItems.sessionId, sessionId), inArray(inboxItems.type, REQUESTS));
        const resolution = change.op === 'close' ? change.resolution : 'expired';
        changed = close(db, which, resolution, now) || changed;
      }
    }
    return changed;
  });
}

function close(db: Db, which: ReturnType<typeof eq> | undefined, resolution: string, now: string): boolean {
  const result = db
    .update(inboxItems)
    .set({ state: 'done', resolvedAt: now, resolution })
    .where(and(which, inArray(inboxItems.state, LIVE)))
    .run();
  return result.changes > 0;
}

/** Open and snoozed items of sessions still in the tree, oldest first. A snooze that has passed reads as open. */
export function listInbox(db: Db, now: string): InboxItem[] {
  return db
    .select({ item: inboxItems })
    .from(inboxItems)
    .innerJoin(sessions, eq(sessions.id, inboxItems.sessionId))
    .where(and(inArray(inboxItems.state, LIVE), isNull(sessions.archivedAt)))
    .orderBy(asc(inboxItems.createdAt))
    .all()
    .map(({ item }) => {
      const woke = item.state === 'snoozed' && (item.snoozedUntil ?? '') <= now;
      return toItem(woke ? { ...item, state: 'open', snoozedUntil: null } : item);
    });
}

export function getInboxItem(db: Db, id: string): InboxItem | undefined {
  const row = db.select().from(inboxItems).where(eq(inboxItems.id, id)).get();
  return row && toItem(row);
}

/** Closes one item (answered, or marked done). Returns false if it was already closed. */
export function resolveInboxItem(
  db: Db,
  id: string,
  resolution: 'answered' | 'done' | 'expired',
  now: string,
): boolean {
  return close(db, eq(inboxItems.id, id), resolution, now);
}

export function snoozeInboxItem(db: Db, id: string, until: string): boolean {
  const result = db
    .update(inboxItems)
    .set({ state: 'snoozed', snoozedUntil: until })
    .where(and(eq(inboxItems.id, id), inArray(inboxItems.state, LIVE)))
    .run();
  return result.changes > 0;
}

/** On boot no process is running, so no request can still be answered. */
export function expireAllRequests(db: Db, now: string): void {
  close(db, inArray(inboxItems.type, REQUESTS), 'expired', now);
}
