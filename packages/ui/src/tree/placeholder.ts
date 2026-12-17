/** The kinds of node the tree panel creates straight away, without asking for a name first. */
export type NamedKind = 'initiative' | 'direction' | 'group' | 'feature';

const base: Record<NamedKind, string> = {
  initiative: 'New initiative',
  direction: 'New direction',
  group: 'New group',
  feature: 'New feature',
};

/**
 * The placeholder name for a new node: "New group", or "New group 2", "New group 3"… when its siblings already
 * use the earlier ones. Pure.
 */
export function placeholderName(kind: NamedKind, siblingNames: readonly string[]): string {
  const taken = new Set(siblingNames);
  const name = base[kind];
  if (!taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}
