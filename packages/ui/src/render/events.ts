import type { StoredEvent } from '@iw/shared';

/**
 * Turns stored events into display rows. All rendering rules live here so they can be restyled
 * or replaced (milestone 2 adds final-answer cards and folded working-out) without touching components.
 */
export type Row =
  | { kind: 'user'; key: string; text: string }
  | { kind: 'assistant'; key: string; text: string }
  | { kind: 'tool'; key: string; text: string }
  | { kind: 'notice'; key: string; text: string };

export function toRows(events: StoredEvent[]): Row[] {
  const rows: Row[] = [];
  for (const { seq, body } of events) {
    const key = String(seq);
    switch (body.type) {
      case 'user_message':
        rows.push({ kind: 'user', key, text: body.text });
        break;
      case 'text':
        rows.push({ kind: 'assistant', key, text: body.text });
        break;
      case 'tool_call':
        rows.push({ kind: 'tool', key, text: `${body.name} ${JSON.stringify(body.input)}` });
        break;
      case 'tool_result':
        rows.push({ kind: 'tool', key, text: `→ ${JSON.stringify(body.output)}` });
        break;
      case 'final':
        if (body.result !== 'success') rows.push({ kind: 'notice', key, text: `Turn ended: ${body.result}` });
        break;
      case 'error':
        rows.push({ kind: 'notice', key, text: `Error: ${body.message}` });
        break;
    }
  }
  return rows;
}
