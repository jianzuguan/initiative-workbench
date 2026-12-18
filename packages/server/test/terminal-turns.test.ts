import type { EngineEventBody } from '@iw/shared';
import { describe, expect, it } from 'vitest';
import type { TranscriptEntry } from '../src/engines/types.ts';
import { terminalTurns } from '../src/supervisor/terminal-turns.ts';

const prompt = (id: string, text: string): TranscriptEntry => ({ id, bodies: [{ type: 'user_message', text }] });
const answer = (id: string, text: string): TranscriptEntry => ({
  id,
  bodies: [{ type: 'text', messageId: `${id}:0`, text, fromSubagent: false }],
});
const success: EngineEventBody = { type: 'final', result: 'success' };
const interrupted: EngineEventBody = { type: 'final', result: 'interrupted' };
const body = (entry: TranscriptEntry | undefined) => entry?.bodies[0];

describe('terminalTurns', () => {
  const chat = [prompt('u1', 'from the chat'), answer('a1', 'chat answer')];
  const typed = [prompt('u2', 'from the terminal'), answer('a2', 'terminal answer')];

  it('brings in only what came after the mark, closing each turn', () => {
    expect(terminalTurns([...chat, ...typed], 'a1')).toEqual([body(typed[0]), body(typed[1]), success]);
  });

  it('brings in everything when the chat had nothing yet', () => {
    expect(terminalTurns(typed, '')).toEqual([body(typed[0]), body(typed[1]), success]);
  });

  it('brings in nothing when nothing was typed', () => {
    expect(terminalTurns(chat, 'a1')).toEqual([]);
    expect(terminalTurns([], '')).toEqual([]);
  });

  it('brings in everything when the mark is gone (rewound in the terminal)', () => {
    expect(terminalTurns(typed, 'a1')).toEqual([body(typed[0]), body(typed[1]), success]);
  });

  it('closes a turn before the next prompt, and an unanswered prompt as interrupted', () => {
    const entries = [prompt('u1', 'one'), answer('a1', 'yes'), prompt('u2', 'two'), prompt('u3', 'three')];
    expect(terminalTurns(entries, '')).toEqual([
      body(entries[0]),
      body(entries[1]),
      success,
      body(entries[2]),
      interrupted,
      body(entries[3]),
      interrupted,
    ]);
  });

  it('closes output that has no prompt of its own (more of the chat’s last turn) as answered', () => {
    expect(terminalTurns([answer('a9', 'more')], '')).toEqual([body(answer('a9', 'more')), success]);
  });

  it('skips entries with nothing to show but still counts them for the mark', () => {
    const quiet: TranscriptEntry = { id: 'q', bodies: [] };
    expect(terminalTurns([...chat, quiet], 'a1')).toEqual([]);
    expect(terminalTurns([...chat, quiet, ...typed], 'q')).toEqual([body(typed[0]), body(typed[1]), success]);
  });
});
