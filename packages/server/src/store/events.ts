import type { EngineEventBody, StoredEvent } from '@iw/shared';
import { and, asc, desc, eq, gt, inArray, lte, max, or, type SQL } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { events, rawEvents, sessions } from '../db/schema.ts';

export type EventBatch = { raw?: { engine: string; json: unknown }; bodies: EngineEventBody[] };

type Row = typeof events.$inferSelect;

/**
 * The rows that make up a session's history. A fork stores only its own events: the ones before its
 * fork point are read from the session it was forked from (and from that one's source, if it is a
 * fork too), so branching never copies a conversation. Forks made before this rule hold their own copy
 * and have no fork point, so they read only their own rows.
 */
function historyOf(db: Db, sessionId: string): SQL | undefined {
  const parts: SQL[] = [];
  let id: string | null = sessionId;
  let upTo: number | undefined;
  while (id) {
    const session: { forkedFromId: string | null; forkedFromSeq: number | null } | undefined = db
      .select({ forkedFromId: sessions.forkedFromId, forkedFromSeq: sessions.forkedFromSeq })
      .from(sessions)
      .where(eq(sessions.id, id))
      .get();
    const after = session?.forkedFromSeq ?? 0;
    parts.push(
      and(
        eq(events.sessionId, id),
        gt(events.seq, after),
        upTo === undefined ? undefined : lte(events.seq, upTo),
      ) as SQL,
    );
    // A fork made at an earlier turn of a fork reads its source only up to that turn.
    upTo = Math.min(upTo ?? after, after);
    id = session?.forkedFromSeq == null ? null : session.forkedFromId;
  }
  return or(...parts);
}

/** Events read through a fork's source still belong, on the wire, to the session asked for. */
const toStored = (sessionId: string, row: Row): StoredEvent => ({
  sessionId,
  seq: row.seq,
  createdAt: row.createdAt,
  body: JSON.parse(row.bodyJson),
});

/** The last sequence number in a session's history: its own last event, else its fork point, else 0. */
export function lastSeq(db: Db, sessionId: string): number {
  const own = db
    .select({ seq: max(events.seq) })
    .from(events)
    .where(eq(events.sessionId, sessionId))
    .get()?.seq;
  if (own != null) return own;
  return db.select({ seq: sessions.forkedFromSeq }).from(sessions).where(eq(sessions.id, sessionId)).get()?.seq ?? 0;
}

/**
 * Stores one raw engine message and the events normalized from it, in one transaction.
 * Sequence numbers are assigned here: gap-free and increasing per session (a fork carries on from its fork point).
 */
export function appendEvents(db: Db, sessionId: string, batch: EventBatch): StoredEvent[] {
  return db.transaction((tx) => {
    const rawEventId = batch.raw
      ? tx
          .insert(rawEvents)
          .values({ sessionId, engine: batch.raw.engine, rawJson: JSON.stringify(batch.raw.json) })
          .returning({ id: rawEvents.id })
          .get().id
      : null;
    let seq = lastSeq(db, sessionId);
    return batch.bodies.map((body) => {
      seq += 1;
      const row = tx
        .insert(events)
        .values({ sessionId, seq, rawEventId, type: body.type, bodyJson: JSON.stringify(body) })
        .returning()
        .get();
      return { sessionId, seq, createdAt: row.createdAt, body };
    });
  });
}

/**
 * The latest events that decide a session's answer (messages, text and turn ends), oldest first,
 * at most `limit` of them, so a long history isn't read in full.
 */
export function answerEvents(db: Db, sessionId: string, limit = 500): StoredEvent[] {
  return db
    .select()
    .from(events)
    .where(and(historyOf(db, sessionId), inArray(events.type, ['user_message', 'text', 'final'])))
    .orderBy(desc(events.seq))
    .limit(limit)
    .all()
    .reverse()
    .map((row) => toStored(sessionId, row));
}

export function listEvents(db: Db, sessionId: string, afterSeq = 0): StoredEvent[] {
  return db
    .select()
    .from(events)
    .where(and(historyOf(db, sessionId), gt(events.seq, afterSeq)))
    .orderBy(asc(events.seq))
    .all()
    .map((row) => toStored(sessionId, row));
}

/** The event at `seq` in a session's history (its own, or read through from its fork source). */
export function eventAt(db: Db, sessionId: string, seq: number): StoredEvent | undefined {
  const row = db
    .select()
    .from(events)
    .where(and(historyOf(db, sessionId), eq(events.seq, seq)))
    .get();
  return row && toStored(sessionId, row);
}
