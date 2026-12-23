import type { StoredEvent } from '@iw/shared';

/**
 * All conversation rendering rules live here, as pure functions over stored events.
 *
 * A turn is: the user's prompt → the working-out (intermediate text, thinking, tool calls,
 * notices) → the final answer. The final answer is the last top-level (not subagent) text of a
 * turn that ended successfully. Interrupted, failed and steered turns (a new prompt arrived
 * before the turn finished) have no final answer: everything stays in the working-out.
 */

export type WorkItem =
  | { kind: 'text'; key: string; text: string }
  | { kind: 'thinking'; key: string; text: string }
  | { kind: 'tool'; key: string; name: string; input: unknown; result?: { output: unknown; isError: boolean } }
  | { kind: 'notice'; key: string; text: string };

export type TurnState = 'running' | 'done' | 'error' | 'interrupted';

export type Turn = {
  key: string;
  /** Absent for events that arrived before any prompt (e.g. a resumed session's start-up). */
  prompt?: string;
  working: WorkItem[];
  final?: string;
  state: TurnState;
  durationMs?: number;
  toolCount: number;
  /** The seq of the event that finished the turn successfully: where "Fork from here" forks. */
  endSeq?: number;
};

type Draft = Turn & { startedAt?: string; lastTopTextIndex?: number };

export function toTurns(events: StoredEvent[]): Turn[] {
  const turns: Turn[] = [];
  let turn: Draft | undefined;

  const open = (key: string, prompt?: string, startedAt?: string): Draft => {
    const draft: Draft = { key, working: [], state: 'running', toolCount: 0 };
    if (prompt !== undefined) draft.prompt = prompt;
    if (startedAt !== undefined) draft.startedAt = startedAt;
    return draft;
  };
  const close = () => {
    if (turn && (turn.prompt !== undefined || turn.working.length || turn.final !== undefined)) {
      turns.push(finish(turn));
    }
    turn = undefined;
  };
  const current = (key: string): Draft => {
    turn ??= open(key);
    return turn;
  };

  for (const { seq, createdAt, body } of events) {
    const key = String(seq);
    switch (body.type) {
      case 'user_message':
        // Steered: a new prompt arrived before the previous turn finished.
        if (turn?.state === 'running') turn.state = 'interrupted';
        close();
        turn = open(key, body.text, createdAt);
        break;
      case 'text': {
        const t = current(key);
        t.working.push({ kind: 'text', key, text: body.text });
        if (!body.fromSubagent) t.lastTopTextIndex = t.working.length - 1;
        break;
      }
      case 'thinking':
        current(key).working.push({ kind: 'thinking', key, text: body.text });
        break;
      case 'tool_call': {
        const t = current(key);
        t.working.push({ kind: 'tool', key: body.toolUseId, name: body.name, input: body.input });
        t.toolCount += 1;
        break;
      }
      case 'tool_result': {
        const tool = turn?.working.find((item) => item.kind === 'tool' && item.key === body.toolUseId);
        if (tool?.kind === 'tool') tool.result = { output: body.output, isError: body.isError };
        break;
      }
      case 'question':
        current(key).working.push({
          kind: 'notice',
          key,
          text: `Asked: ${body.questions.map((q) => q.question).join(' / ')}`,
        });
        break;
      case 'permission':
        current(key).working.push({ kind: 'notice', key, text: `Asked permission to use ${body.toolName}` });
        break;
      case 'error':
        current(key).working.push({ kind: 'notice', key, text: `Error: ${body.message}` });
        break;
      case 'final': {
        const t = current(key);
        t.state = body.result === 'success' ? 'done' : body.result;
        if (t.state === 'done') t.endSeq = seq;
        const duration = body.durationMs || elapsed(t.startedAt, createdAt);
        if (duration !== undefined) t.durationMs = duration;
        if (t.state === 'done' && t.lastTopTextIndex !== undefined) {
          const [answer] = t.working.splice(t.lastTopTextIndex, 1);
          if (answer?.kind === 'text') t.final = answer.text;
        }
        close();
        break;
      }
      default:
        break; // status and meta events don't render
    }
  }
  close();
  return turns;
}

function finish(draft: Draft): Turn {
  const { startedAt: _startedAt, lastTopTextIndex: _index, ...turn } = draft;
  return turn;
}

function elapsed(from: string | undefined, to: string): number | undefined {
  if (!from) return undefined;
  const ms = Date.parse(to) - Date.parse(from);
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
}

/** One-line summary for the folded working-out row, e.g. "Worked for 3.2s · 2 tool calls · 1 message". */
export function summarize(turn: Turn): string {
  const count = (n: number, word: string) => (n ? [`${n} ${word}${n === 1 ? '' : 's'}`] : []);
  const messages = turn.working.filter((item) => item.kind === 'text' || item.kind === 'thinking').length;
  const notices = turn.working.filter((item) => item.kind === 'notice').length;
  let head = 'Worked';
  if (turn.state === 'running') head = 'Working…';
  else if (turn.durationMs !== undefined) head = `Worked for ${(turn.durationMs / 1000).toFixed(1)}s`;
  return [head, ...count(turn.toolCount, 'tool call'), ...count(messages, 'message'), ...count(notices, 'notice')].join(
    ' · ',
  );
}

/** Notice shown under a turn that ended without an answer. */
export function endNotice(turn: Turn): string | undefined {
  if (turn.state === 'error') return 'Turn ended with an error.';
  if (turn.state === 'interrupted') return 'Turn stopped before it finished.';
  return undefined;
}

/** Compact one-line form of a tool input or output. */
export function compact(value: unknown, max = 160): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (text === undefined) return '';
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
