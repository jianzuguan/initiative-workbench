export type Ordered = { id: string; order: number };

/**
 * Moves `id` to `index` among `siblings` (clamped to the end) and renumbers them 0..n-1.
 * `id` may come from another parent, in which case it is inserted. Returns only the items whose order changed.
 */
export function reorder(siblings: Ordered[], id: string, index: number): Ordered[] {
  const others = [...siblings].sort((a, b) => a.order - b.order).filter((item) => item.id !== id);
  const moved = siblings.find((item) => item.id === id) ?? { id, order: Number.NaN };
  others.splice(Math.max(0, Math.min(index, others.length)), 0, moved);
  return others.flatMap((item, order) => (item.order === order ? [] : [{ id: item.id, order }]));
}
