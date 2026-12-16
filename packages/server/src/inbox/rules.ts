import type { InboxItemType, InboxPayload, StoredEvent } from '@iw/shared';

/** How one stored event changes the inbox. Pure; `store/inbox.ts` applies the changes. */
export type InboxChange =
  | { op: 'open'; dedupeKey: string; type: InboxItemType; summary: string; payload: InboxPayload; eventSeq: number }
  | { op: 'close'; dedupeKey: string; resolution: 'cancelled' | 'done' }
  /** The session's process ended, so every request it was waiting on is gone. */
  | { op: 'expireRequests' };

/**
 * - a question or permission request opens an item until it is answered or cancelled;
 * - an error opens an item;
 * - a turn that finished cleanly opens one "review" item per session, which closes when you
 *   send the session another message;
 * - a process that stops takes its open requests with it.
 */
export function inboxChanges(event: StoredEvent): InboxChange[] {
  const { body, sessionId, seq } = event;
  switch (body.type) {
    case 'question': {
      const [first, ...rest] = body.questions;
      const summary = `${first?.question ?? 'Claude has a question'}${rest.length ? ` (+${rest.length} more)` : ''}`;
      const payload = { type: 'question', requestId: body.requestId, questions: body.questions } as const;
      return [
        {
          op: 'open',
          dedupeKey: requestKey('question', sessionId, body.requestId),
          type: 'question',
          summary,
          payload,
          eventSeq: seq,
        },
      ];
    }
    case 'permission': {
      const payload: InboxPayload = {
        type: 'permission',
        requestId: body.requestId,
        toolName: body.toolName,
        input: body.input,
        ...(body.reason ? { reason: body.reason } : {}),
      };
      const summary = `${body.toolName}: ${describeInput(body.input)}`;
      return [
        {
          op: 'open',
          dedupeKey: requestKey('permission', sessionId, body.requestId),
          type: 'permission',
          summary,
          payload,
          eventSeq: seq,
        },
      ];
    }
    case 'meta': {
      const requestId = cancelledRequest(body.kind, body.data);
      if (!requestId) return [];
      return (['question', 'permission'] as const).map((type) => ({
        op: 'close',
        dedupeKey: requestKey(type, sessionId, requestId),
        resolution: 'cancelled',
      }));
    }
    case 'error':
      return [
        {
          op: 'open',
          dedupeKey: `error:${sessionId}:${seq}`,
          type: 'error',
          summary: body.message,
          payload: { type: 'error', code: body.code, message: body.message },
          eventSeq: seq,
        },
      ];
    case 'final':
      if (body.result !== 'success') return [];
      return [
        {
          op: 'open',
          dedupeKey: reviewKey(sessionId),
          type: 'review',
          summary: 'Finished, ready for review',
          payload: { type: 'review' },
          eventSeq: seq,
        },
      ];
    case 'user_message':
      return [{ op: 'close', dedupeKey: reviewKey(sessionId), resolution: 'done' }];
    case 'status':
      return body.status === 'stopped' ? [{ op: 'expireRequests' }] : [];
    default:
      return [];
  }
}

/** Request ids are only unique within one engine process, so the key includes the session. */
export const requestKey = (type: 'question' | 'permission', sessionId: string, requestId: string) =>
  `${type}:${sessionId}:${requestId}`;
const reviewKey = (sessionId: string) => `review:${sessionId}`;

function cancelledRequest(kind: string, data: unknown): string | undefined {
  if (kind !== 'request_cancelled' || typeof data !== 'object' || data === null) return undefined;
  const { requestId } = data as { requestId?: unknown };
  return typeof requestId === 'string' ? requestId : undefined;
}

/** A one-line description of a tool call's input: its command or file if it has one, else its JSON. */
export function describeInput(input: unknown): string {
  const fields = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
  for (const key of ['command', 'file_path', 'path', 'url', 'pattern']) {
    const value = fields[key];
    if (typeof value === 'string' && value) return truncate(value);
  }
  return truncate(JSON.stringify(input) ?? '');
}

const truncate = (text: string, max = 120) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
