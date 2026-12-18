import { describe, expect, it } from 'vitest';
import { placeholderName } from '../src/tree/placeholder.ts';

describe('placeholderName', () => {
  it('names a new node', () => {
    expect(placeholderName([])).toBe('New node');
  });

  it('ignores siblings with other names', () => {
    expect(placeholderName(['Research', 'New nodes'])).toBe('New node');
  });

  it('numbers the name when a sibling already has it, starting at 2', () => {
    expect(placeholderName(['New node'])).toBe('New node 2');
  });

  it('takes the first free number', () => {
    expect(placeholderName(['New node', 'New node 2', 'New node 4'])).toBe('New node 3');
  });
});
