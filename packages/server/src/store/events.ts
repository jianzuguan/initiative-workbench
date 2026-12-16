import type { EngineEventBody, StoredEvent } from '@iw/shared';
import { and, asc, eq, gt, max } from 'drizzle-orm';
import type { Db } from '../db/open.ts';
import { events, rawEvents } from '../db/schema.ts';

export type EventBatch = { raw?: { engine: string; json: unknown }; bodies: EngineEventBody[] };

/**
 * Stores one raw engine message and the events normalized from it, in one transaction.
 * Sequence numbers are assigned here: gap-free and increasing per session.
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
    let seq =
      tx
        .select({ seq: max(events.seq) })
        .from(events)
        .where(eq(events.sessionId, sessionId))
        .get()?.seq ?? 0;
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

export function listEvents(db: Db, sessionId: string, afterSeq = 0): StoredEvent[] {
  return db
    .select()
    .from(events)
    .where(and(eq(events.sessionId, sessionId), gt(events.seq, afterSeq)))
    .orderBy(asc(events.seq))
    .all()
    .map((row) => ({ sessionId, seq: row.seq, createdAt: row.createdAt, body: JSON.parse(row.bodyJson) }));
}

/**
 * Copies a session's events into another (a new branch), keeping their sequence numbers, so the
 * branch shows the conversation it was forked from. Raw engine messages stay with the original.
 */
export function copyEvents(db: Db, fromSessionId: string, toSessionId: string): void {
  const rows = db.select().from(events).where(eq(events.sessionId, fromSessionId)).orderBy(asc(events.seq)).all();
  for (const row of rows) {
    db.insert(events)
      .values({
        sessionId: toSessionId,
        seq: row.seq,
        type: row.type,
        bodyJson: row.bodyJson,
        createdAt: row.createdAt,
      })
      .run();
  }
}
