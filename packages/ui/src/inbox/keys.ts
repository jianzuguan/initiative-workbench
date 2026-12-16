import type { AnswerRequest, InboxItem } from '@iw/shared';

/** What a key press in the inbox asks for. */
export type InboxCommand =
  | { kind: 'move'; by: 1 | -1 }
  | { kind: 'open' }
  | { kind: 'answer'; answer: AnswerRequest }
  | { kind: 'done' }
  | { kind: 'snooze' }
  | { kind: 'research' };

export type KeyPress = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean };

/** The keys, for the hint line under the inbox. */
export const INBOX_KEYS: [string, string][] = [
  ['j / k', 'next / previous'],
  ['Enter', 'open'],
  ['y / n', 'allow / deny'],
  ['1–9', 'pick an option'],
  ['e', 'done'],
  ['s', 'snooze 1h'],
  ['r', 'research it'],
  ['i', 'jump to the inbox'],
];

/**
 * Turns a key press on the selected inbox item into a command, or undefined when the key means
 * nothing for that item. Shortcuts with Ctrl, Cmd or Alt are left to the browser. Pure.
 */
export function inboxCommand(press: KeyPress, item: InboxItem | undefined): InboxCommand | undefined {
  if (press.ctrlKey || press.metaKey || press.altKey) return undefined;
  const { key } = press;
  if (key === 'j' || key === 'ArrowDown') return { kind: 'move', by: 1 };
  if (key === 'k' || key === 'ArrowUp') return { kind: 'move', by: -1 };
  if (!item) return undefined;
  if (key === 'Enter' || key === 'o') return { kind: 'open' };
  if (key === 's') return item.state === 'open' ? { kind: 'snooze' } : undefined;
  if (key === 'r') return canResearch(item) ? { kind: 'research' } : undefined;
  const { payload } = item;
  // "Always allow" lasts, so it stays a deliberate click on the card, not a key.
  if (payload.type === 'permission') {
    if (key === 'y') return { kind: 'answer', answer: { kind: 'permission', decision: 'allow' } };
    if (key === 'n') return { kind: 'answer', answer: { kind: 'permission', decision: 'deny' } };
    return undefined;
  }
  if (payload.type === 'question') {
    // Only a single question with options can be answered by one key.
    const [only, ...rest] = payload.questions;
    const option = /^[1-9]$/.test(key) && only && !rest.length ? only.options[Number(key) - 1] : undefined;
    return option && only
      ? { kind: 'answer', answer: { kind: 'question', answers: { [only.question]: option } } }
      : undefined;
  }
  return key === 'e' ? { kind: 'done' } : undefined;
}

/** Whether an item can be researched: not yet, or the last try stopped without an answer. Pure. */
export const canResearch = (item: InboxItem) => !item.research || item.research.state === 'stopped';

/** The item `by` steps from the selected one, staying at the ends. No selection starts at the top. Pure. */
export function moveSelection(ids: string[], selectedId: string | undefined, by: 1 | -1): string | undefined {
  const at = selectedId ? ids.indexOf(selectedId) : -1;
  if (at < 0) return ids[0];
  return ids[Math.min(ids.length - 1, Math.max(0, at + by))];
}

/**
 * Keeps the selection steady when the list changes: the same item if it is still there, otherwise
 * the item that took its place (so answering one moves on to the next), otherwise the last. Pure.
 */
export function keepSelection(
  ids: string[],
  previousIds: string[],
  selectedId: string | undefined,
): string | undefined {
  if (!selectedId || ids.includes(selectedId)) return selectedId;
  const was = previousIds.indexOf(selectedId);
  // The first item after it that is still listed.
  for (const id of previousIds.slice(was + 1)) if (ids.includes(id)) return id;
  return ids.at(-1);
}

/** The item to select once `id` leaves the list: the next one, else the one before. Pure. */
export function neighbour(ids: string[], id: string): string | undefined {
  const at = ids.indexOf(id);
  return ids[at + 1] ?? ids[at - 1];
}
