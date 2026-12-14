import { describe, expect, it } from 'vitest';
import { entries } from '../src/design-system/catalogue/entries.tsx';
import * as designSystem from '../src/design-system/index.ts';

describe('design system catalogue', () => {
  it('has an entry for every exported component', () => {
    const components = Object.keys(designSystem).filter((name) => /^[A-Z]/.test(name));
    const catalogued = new Set(entries.map((entry) => entry.name.split(' ')[0]));
    expect(components.filter((name) => !catalogued.has(name))).toEqual([]);
  });

  it('has no duplicate entries', () => {
    const names = entries.map((entry) => entry.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
