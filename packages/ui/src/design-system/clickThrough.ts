/** Things inside a clickable card that keep their own click: buttons, links, fields. */
const CONTROLS = 'button, a, input, textarea, select, label, [role="button"], [contenteditable="true"]';

/**
 * Whether a click on a clickable card means the card itself: not when it landed on a control
 * inside it, and not when it ended a text selection (so you can still copy a summary). Pure.
 */
export function clicksCard(target: { closest(selector: string): unknown } | null, selecting: boolean): boolean {
  if (selecting || !target) return false;
  return !target.closest(CONTROLS);
}
