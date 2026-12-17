import { describe, expect, it } from 'vitest';
import { placeholderName } from '../src/tree/placeholder.ts';

describe('placeholderName', () => {
  it('names each kind of node', () => {
    expect(placeholderName('initiative', [])).toBe('New initiative');
    expect(placeholderName('direction', [])).toBe('New direction');
    expect(placeholderName('group', [])).toBe('New group');
    expect(placeholderName('feature', [])).toBe('New feature');
  });

  it('ignores siblings with other names', () => {
    expect(placeholderName('group', ['Research', 'New feature'])).toBe('New group');
  });

  it('numbers the name when a sibling already has it, starting at 2', () => {
    expect(placeholderName('group', ['New group'])).toBe('New group 2');
  });

  it('takes the first free number', () => {
    expect(placeholderName('feature', ['New feature', 'New feature 2', 'New feature 4'])).toBe('New feature 3');
  });
});
