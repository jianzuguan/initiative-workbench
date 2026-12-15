import { describe, expect, it } from 'vitest';
import { type Ordered, reorder } from '../src/organization/reorder.ts';

const items = (...ids: string[]): Ordered[] => ids.map((id, order) => ({ id, order }));

/** Applies the changes and reads the ids back in order. */
function orderAfter(siblings: Ordered[], id: string, index: number): string[] {
  const changes = new Map(reorder(siblings, id, index).map((c) => [c.id, c.order]));
  const all = siblings.some((s) => s.id === id) ? siblings : [...siblings, { id, order: -1 }];
  return all
    .map((s) => ({ id: s.id, order: changes.get(s.id) ?? s.order }))
    .sort((a, b) => a.order - b.order)
    .map((s) => s.id);
}

describe('reorder', () => {
  it('moves an item down and up within its siblings', () => {
    expect(orderAfter(items('a', 'b', 'c', 'd'), 'a', 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(orderAfter(items('a', 'b', 'c', 'd'), 'd', 0)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('returns only the items whose order changed', () => {
    expect(reorder(items('a', 'b', 'c', 'd'), 'c', 1)).toEqual([
      { id: 'c', order: 1 },
      { id: 'b', order: 2 },
    ]);
    expect(reorder(items('a', 'b'), 'a', 0)).toEqual([]);
  });

  it('clamps an index past the end', () => {
    expect(orderAfter(items('a', 'b', 'c'), 'a', 99)).toEqual(['b', 'c', 'a']);
  });

  it('inserts an item that comes from another parent', () => {
    expect(orderAfter(items('a', 'b'), 'x', 1)).toEqual(['a', 'x', 'b']);
    expect(reorder([], 'x', 5)).toEqual([{ id: 'x', order: 0 }]);
  });

  it('renumbers gaps and duplicates into 0..n-1 by current order', () => {
    const messy = [
      { id: 'a', order: 10 },
      { id: 'b', order: 3 },
      { id: 'c', order: 3 },
    ];
    expect(orderAfter(messy, 'a', 0)).toEqual(['a', 'b', 'c']);
    const orders = reorder(messy, 'a', 0).map((c) => c.order);
    expect(orders.sort()).toEqual([0, 1, 2]);
  });
});
