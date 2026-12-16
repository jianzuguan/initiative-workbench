import type { EngineEventBody, InboxItem, SessionStatus } from '@iw/shared';
import type { InboxChange } from './rules.ts';

/**
 * The answer of a session's latest cleanly finished turn: its last top-level text, the same text
 * the conversation shows as the final answer. Null until a turn finishes with text. Pure.
 */
export function latestAnswer(bodies: EngineEventBody[]): string | null {
  let answer: string | null = null;
  let last: string | null = null;
  for (const body of bodies) {
    if (body.type === 'user_message') last = null;
    else if (body.type === 'text' && !body.fromSubagent) last = body.text;
    else if (body.type === 'final' && body.result === 'success' && last !== null) answer = last;
  }
  return answer;
}

/**
 * Where a research session is: still working, answered, or stopped without an answer (its turn
 * ended without text, or its process stopped or failed). Nothing yet counts as working. Pure.
 */
export function researchState(
  bodies: EngineEventBody[],
  status: SessionStatus,
): { state: 'working' | 'answered' | 'stopped'; answer: string | null } {
  const answer = latestAnswer(bodies);
  if (answer !== null) return { state: 'answered', answer };
  const last = bodies.findLast((b) => b.type === 'user_message' || b.type === 'final');
  const ended = last?.type === 'final' || status === 'stopped' || status === 'failed';
  return { state: ended ? 'stopped' : 'working', answer };
}

/** What a research session is asked: the item, where it came from, and to only look, not change. Pure. */
export function researchPrompt(item: InboxItem, from: { title: string; lastAnswer: string | null }): string {
  const { payload } = item;
  const ask =
    payload.type === 'question'
      ? `It asked:\n${payload.questions.map((q) => `- ${q.question}${q.options.length ? ` (options: ${q.options.join(', ')})` : ''}`).join('\n')}\n\nFind out what the best answer is, and why.`
      : payload.type === 'permission'
        ? `It wants to use ${payload.toolName} with:\n${JSON.stringify(payload.input, null, 2)}\n${payload.reason ? `Its reason: ${payload.reason}\n` : ''}\nFind out what this would do and whether it is safe to allow.`
        : payload.type === 'error'
          ? `It hit an error (${payload.code}): ${payload.message}\n\nFind out the likely cause and how to fix it.`
          : 'It finished a turn and is waiting for review. Check its work and say what, if anything, needs another look.';
  const context = from.lastAnswer ? `\n\nIts latest answer was:\n${from.lastAnswer}` : '';
  return [
    `Research this for me. Another session, "${from.title}", is waiting on it.`,
    '',
    ask + context,
    '',
    'Only read and look things up: do not change any files. Answer in a few short paragraphs I can act on.',
  ].join('\n');
}

/**
 * A research session reports back on its item's card, so it raises no review item of its own.
 * Errors still show, since they need you either way. Pure.
 */
export function withoutResearchReview(changes: InboxChange[], isResearch: boolean): InboxChange[] {
  return isResearch ? changes.filter((c) => !(c.op === 'open' && c.type === 'review')) : changes;
}
