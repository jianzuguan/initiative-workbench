import { describe, expect, it } from 'vitest';
import { emptyCounts, rollup } from '../src/organization/rollup.ts';

describe('rollup', () => {
  it('has every status at zero for an empty node', () => {
    expect(rollup([])).toEqual(emptyCounts());
    expect(Object.values(emptyCounts()).every((n) => n === 0)).toBe(true);
    expect(Object.keys(emptyCounts())).toContain('needs_input');
  });

  it('counts own sessions per status', () => {
    expect(rollup(['working', 'working', 'done'])).toMatchObject({ working: 2, done: 1, idle: 0 });
  });

  it('adds the counts of every child', () => {
    const child = rollup(['needs_input']);
    const grandchild = rollup(['needs_input', 'failed']);
    const middle = rollup(['idle'], [grandchild]);
    expect(rollup(['working'], [child, middle])).toMatchObject({ working: 1, needs_input: 2, failed: 1, idle: 1 });
  });

  it('does not change its inputs', () => {
    const child = rollup(['done']);
    rollup(['done'], [child]);
    expect(child.done).toBe(1);
  });
});
