import type { EngineEventBody } from '@iw/shared';
import type { TranscriptEntry } from '../engines/types.ts';

/**
 * What was typed in a terminal's Claude Code added to the conversation, as chat events. Pure.
 *
 * `mark` is the id of the last transcript entry the chat already had when it became a
 * terminal ('' for none), so only entries after it are new. If the mark is gone (the conversation
 * was rewound in the terminal), every entry counts as new.
 *
 * A saved transcript has prompts and answers but no "turn ended" markers, so each turn typed in
 * the terminal is closed here: a `final` before the next prompt and at the end, `success` when
 * Claude answered anything and `interrupted` when the prompt got no answer (Claude Code was quit
 * mid-turn).
 */
export function terminalTurns(entries: TranscriptEntry[], mark: string): EngineEventBody[] {
  // No entry has the id '', so an empty mark finds nothing and everything counts as new.
  const after = entries.findIndex((entry) => entry.id === mark);
  const bodies: EngineEventBody[] = [];
  /** undefined: no turn open; false: a prompt with no answer yet; true: answered. */
  let turn: boolean | undefined;
  const close = () => {
    if (turn === undefined) return;
    bodies.push({ type: 'final', result: turn ? 'success' : 'interrupted' });
    turn = undefined;
  };
  for (const body of entries.slice(after + 1).flatMap((entry) => entry.bodies)) {
    if (body.type === 'user_message') {
      close();
      turn = false;
    } else {
      turn = true;
    }
    bodies.push(body);
  }
  close();
  return bodies;
}
