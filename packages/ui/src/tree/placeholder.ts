const BASE = 'New node';

/**
 * The placeholder name for a new node: "New node", or "New node 2", "New node 3"… when its siblings already use the
 * earlier ones. Pure.
 */
export function placeholderName(siblingNames: readonly string[]): string {
  const taken = new Set(siblingNames);
  if (!taken.has(BASE)) return BASE;
  let n = 2;
  while (taken.has(`${BASE} ${n}`)) n++;
  return `${BASE} ${n}`;
}
